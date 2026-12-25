-- Customers must not be able to call the ordering and stock-hold functions
-- with the publishable key: a direct call skips the server action's rate and
-- discount-code limits. place_order, hold_cart and booth_availability become
-- service-role only.
--
-- APPLY ONLY AFTER the app code that calls them with the service role is live
-- in that environment, or ordering stops. Apply by hand after 0152; it does not
-- depend on 0153. The live app calls with the service role first and repeats
-- the call as the visitor on 42501, so it works on both sides of this file.
--
-- Once applied, rolling back or promoting to a deployment from before that code
-- stops ordering. Run these first:
--   GRANT EXECUTE ON FUNCTION qkit.place_order(text, text, jsonb, uuid, text, text)
--     TO anon, authenticated;
--   GRANT EXECUTE ON FUNCTION qkit.hold_cart(uuid, uuid, jsonb)
--     TO anon, authenticated;
--   GRANT EXECUTE ON FUNCTION qkit.booth_availability(uuid, uuid)
--     TO anon, authenticated;
--
-- place_order is 0151's verbatim plus: stored lines are rebuilt from known keys
-- with a numeric quantity, and the result carries "replayed" (true when the
-- idempotency key already placed an order), so the app does not alert the
-- vendor twice.
--
-- rate_limit_reached reads a limiter bucket without counting, so the app can
-- refuse a locked discount-code caller before evaluating the code and count
-- only the wrong ones.

CREATE OR REPLACE FUNCTION qkit.place_order(
  p_short_code      text,
  p_customer_name   text,
  p_items           jsonb,
  p_idempotency_key uuid,
  p_customer_phone  text DEFAULT NULL,
  p_discount_code   text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = qkit
AS $$
DECLARE
  b qkit.booths;
  v_existing_number text;
  v_existing_token uuid;
  v_seq int;
  v_number text;
  v_pay_code text;
  v_try int;
  i int;
  v_token uuid;
  v_total int := 0;
  v_discount jsonb;
  v_discount_cents int := 0;
  v_priced jsonb := '[]'::jsonb;
  v_expects_payment boolean;
  v_payment_kind text;
  v_needs_accept boolean;
  v_open_unpaid int;
  line jsonb;
  v_line jsonb;
  v_replayed boolean := false;
  menu_item jsonb;
  opt jsonb;
  v_qty int;
  v_price int;
  v_cost int;
  v_delta_price int;
  v_delta_cost int;
  v_option_price_delta int;
  v_option_cost_delta int;
  v_combined_price int;
  v_combined_cost int;
  v_remaining jsonb;
  r record;
BEGIN
  IF p_customer_name IS NULL OR length(trim(p_customer_name)) = 0 THEN
    RAISE EXCEPTION 'ORDER_INVALID: name required';
  END IF;

  IF length(p_customer_name) > 100 THEN
    RAISE EXCEPTION 'ORDER_INVALID: name too long';
  END IF;

  SELECT * INTO b FROM qkit.booths WHERE short_code = p_short_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_EXPIRED: unknown code';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT order_number, access_token INTO v_existing_number, v_existing_token
    FROM qkit.orders
    WHERE booth_id = b.id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'order_number', v_existing_number,
        'booth_id', b.id,
        'access_token', v_existing_token,
        'replayed', true);
    END IF;
  END IF;

  IF NOT qkit.check_rate_limit('order:booth:' || b.id::text, 120, 60) THEN
    RAISE EXCEPTION 'ORDER_RATE_LIMITED: booth flood';
  END IF;

  IF NOT qkit.booth_servable(b.id) THEN
    RAISE EXCEPTION 'ORDER_UNSERVABLE: booth not serving';
  END IF;

  IF qkit.booth_pro_gates_active(b.id)
     AND NOT qkit.booth_open(b.hours, now()) THEN
    RAISE EXCEPTION 'ORDER_UNSERVABLE: outside opening hours';
  END IF;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'ORDER_INVALID: empty cart';
  END IF;

  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'ORDER_INVALID: too many items';
  END IF;

  FOR line IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT mi INTO menu_item
    FROM jsonb_array_elements(b.menu_items) AS mi
    WHERE mi->>'id' = line->>'menuItemId';

    IF menu_item IS NULL OR NOT COALESCE((menu_item->>'available')::boolean, true) THEN
      RAISE EXCEPTION 'ORDER_ITEM_UNAVAILABLE: %', line->>'menuItemId';
    END IF;

    v_qty := GREATEST((line->>'quantity')::int, 0);
    IF v_qty = 0 THEN CONTINUE; END IF;

    IF v_qty > 20 THEN
      RAISE EXCEPTION 'ORDER_INVALID: quantity';
    END IF;

    PERFORM qkit.validate_order_options(menu_item, line->'options');

    v_option_price_delta := 0;
    v_option_cost_delta := 0;
    IF line ? 'options' AND jsonb_typeof(line->'options') = 'array' THEN
      IF jsonb_array_length(line->'options') > 20 THEN
        RAISE EXCEPTION 'ORDER_INVALID: too many options';
      END IF;
      FOR opt IN SELECT * FROM jsonb_array_elements(line->'options') LOOP
        SELECT (c->>'price_delta_cents')::int, (c->>'cost_delta_cents')::int
        INTO v_delta_price, v_delta_cost
        FROM jsonb_array_elements(COALESCE(menu_item->'option_groups', '[]'::jsonb)) AS g,
             jsonb_array_elements(g->'choices') AS c
        WHERE g->>'label' = opt->>'group'
          AND c->>'label' = opt->>'choice';

        IF NOT FOUND THEN
          RAISE EXCEPTION 'ORDER_INVALID: unknown option';
        END IF;
        v_option_price_delta := v_option_price_delta + COALESCE(v_delta_price, 0);
        v_option_cost_delta := v_option_cost_delta + COALESCE(v_delta_cost, 0);
      END LOOP;
    END IF;

    v_price := (menu_item->>'price_cents')::int;
    v_cost  := (menu_item->>'cost_cents')::int;
    v_combined_price := COALESCE(v_price, 0) + v_option_price_delta;
    v_combined_cost  := COALESCE(v_cost, 0) + v_option_cost_delta;
    v_total := v_total + v_combined_price * v_qty;

    -- Built from known keys only: the stored line is read back through a
    -- strict schema, and the caller controls every other key.
    v_line := jsonb_build_object(
      'menuItemId', menu_item->>'id',
      'name', menu_item->>'name',
      'quantity', v_qty);
    IF jsonb_typeof(line->'options') = 'array' THEN
      v_line := v_line || jsonb_build_object('options', (
        SELECT COALESCE(jsonb_agg(
          jsonb_build_object('group', o->>'group', 'choice', o->>'choice')
        ), '[]'::jsonb)
        FROM jsonb_array_elements(line->'options') AS o
      ));
    END IF;

    v_priced := v_priced || jsonb_build_array(
      v_line
      -- Same "Free" convention as base price: only stamp price_cents when
      -- the item was priced OR a selected choice added a cost — an unpriced
      -- item with no priced choices stays keyless, not price_cents:0.
      || CASE WHEN v_price IS NOT NULL OR v_option_price_delta > 0
           THEN jsonb_build_object('price_cents', v_combined_price)
           ELSE '{}'::jsonb END
      || CASE WHEN v_cost IS NOT NULL OR v_option_cost_delta > 0
           THEN jsonb_build_object('cost_cents', v_combined_cost)
           ELSE '{}'::jsonb END
    );
  END LOOP;

  IF jsonb_array_length(v_priced) = 0 THEN
    RAISE EXCEPTION 'ORDER_INVALID: empty cart';
  END IF;

  IF p_discount_code IS NOT NULL AND length(trim(p_discount_code)) > 0 AND v_total > 0 THEN
    v_discount := qkit.resolve_discount(b.vendor_id, b.id, p_discount_code, v_total, v_priced);
    v_discount_cents := (v_discount->>'discount_cents')::int;
    v_total := v_total - v_discount_cents;
  END IF;

  v_payment_kind := b.payment->>'kind';
  v_expects_payment := v_payment_kind IS NOT NULL AND v_payment_kind <> 'stripe' AND v_total > 0;
  v_needs_accept := b.requires_arrival_confirm OR NOT b.print_enabled;

  -- Pending orders hold stock and nothing else stops an anonymous caller from
  -- opening many of them, so a payment-first booth refuses new orders while 30
  -- are still awaiting payment inside the abandonment window. Pay-at-counter
  -- booths start orders as not_required and never reach this count.
  IF v_expects_payment THEN
    SELECT count(*) INTO v_open_unpaid
    FROM qkit.orders o
    WHERE o.booth_id = b.id
      AND o.payment_status = 'pending'
      AND o.status NOT IN ('completed', 'cancelled')
      AND o.created_at > now() - interval '30 minutes';
    IF v_open_unpaid >= 30 THEN
      RAISE EXCEPTION 'ORDER_BUSY: too many unpaid orders';
    END IF;
  END IF;

  IF v_expects_payment THEN
    v_number := NULL;
  ELSE
    UPDATE qkit.booths SET order_seq = order_seq + 1
    WHERE id = b.id RETURNING order_seq INTO v_seq;
    v_number := lpad(v_seq::text, greatest(4, length(v_seq::text)), '0');
  END IF;

  -- Paid orders no longer increment order_seq at creation. They still need
  -- the same booth lock as walkup/free orders before reading available stock.
  -- Rate-limit rows are insufficient: QR and walkup use different keys, and
  -- QR keys also change at the fixed-window boundary.
  PERFORM 1 FROM qkit.booths WHERE id = b.id FOR UPDATE;

  v_remaining := qkit.booth_remaining_stock(b.id);
  FOR r IN SELECT menu_item_id AS id, qty AS want
           FROM qkit.order_item_quantities(v_priced) LOOP
    IF v_remaining ? r.id AND r.want > (v_remaining->>r.id)::int THEN
      RAISE EXCEPTION 'ORDER_SOLD_OUT: %', r.id;
    END IF;
  END LOOP;

  -- A payment-first order has no number until it is paid, yet the PayNow QR
  -- the customer pays from needs a readable bank reference. A four-letter code
  -- (no I or O, no digits) can never be mistaken for an order number. The
  -- booth row is locked above, so checking for a clash and inserting cannot
  -- race with another order of this booth. Giving up after 30 tries leaves the
  -- code NULL, which only costs the readable reference, never the order.
  IF v_number IS NULL THEN
    FOR v_try IN 1..30 LOOP
      v_pay_code := '';
      FOR i IN 1..4 LOOP
        v_pay_code := v_pay_code || substr('ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random() * 24)::int, 1);
      END LOOP;
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM qkit.orders o
        WHERE o.booth_id = b.id
          AND o.pay_code = v_pay_code
          AND (o.created_at AT TIME ZONE 'Asia/Singapore')::date
            = (now() AT TIME ZONE 'Asia/Singapore')::date
      );
      v_pay_code := NULL;
    END LOOP;
  END IF;

  INSERT INTO qkit.orders (
    booth_id, order_number, pay_code, customer_name, items, total_cents,
    status, payment_status, payment_method_kind, idempotency_key,
    discount_code, discount_cents, discount_code_id, discount_label
  ) VALUES (
    b.id, v_number, v_pay_code, p_customer_name, v_priced, v_total,
    (CASE WHEN v_expects_payment OR v_needs_accept THEN 'pending' ELSE 'preparing' END)::qkit.order_status,
    (CASE WHEN v_expects_payment THEN 'pending' ELSE 'not_required' END)::qkit.payment_status,
    CASE WHEN v_expects_payment THEN v_payment_kind ELSE NULL END,
    p_idempotency_key,
    v_discount->>'code', v_discount_cents, (v_discount->>'id')::uuid, v_discount->>'label'
  )
  ON CONFLICT (booth_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
  RETURNING access_token INTO v_token;

  IF NOT FOUND THEN
    -- Lost the idempotency race: another request inserted first. Return its row.
    v_replayed := true;
    SELECT order_number, access_token INTO v_number, v_token
    FROM qkit.orders
    WHERE booth_id = b.id AND idempotency_key = p_idempotency_key;
  ELSIF v_discount IS NOT NULL THEN
    -- The conditional UPDATE is the atomic redemption: two orders racing for the
    -- last use serialize on the row lock and the loser re-checks the cap, so the
    -- raise rolls back its order insert too.
    UPDATE qkit.discount_codes SET uses = uses + 1
    WHERE id = (v_discount->>'id')::uuid
      AND active
      AND (expires_at IS NULL OR expires_at > now())
      AND (max_uses IS NULL OR uses < max_uses);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'DISCOUNT_USED_UP: code no longer available';
    END IF;
  END IF;

  -- Cross-kit customer identity: a genuinely optional convenience, not a
  -- required identity check — skipped entirely when the customer declined to
  -- give a phone, and guarded (see header) for the CI/local Postgres that has
  -- no merqo schema at all.
  IF p_customer_phone IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.routines
      WHERE routine_schema = 'merqo' AND routine_name = 'upsert_customer'
    ) THEN
      PERFORM merqo.upsert_customer(b.vendor_id, p_customer_phone, p_customer_name);
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'order_number', v_number,
    'booth_id', b.id,
    'access_token', v_token,
    'replayed', v_replayed);
END;
$$;

GRANT EXECUTE ON FUNCTION qkit.place_order(text, text, jsonb, uuid, text, text) TO service_role;
REVOKE ALL ON FUNCTION qkit.place_order(text, text, jsonb, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION qkit.hold_cart(uuid, uuid, jsonb) TO service_role;
REVOKE ALL ON FUNCTION qkit.hold_cart(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION qkit.booth_availability(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION qkit.booth_availability(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Same fixed-window formula as check_rate_limit, or the two would read and
-- count different buckets.
CREATE OR REPLACE FUNCTION qkit.rate_limit_reached(
  p_key text,
  p_limit int,
  p_window_seconds int
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = qkit
AS $$
  SELECT EXISTS (
    SELECT 1 FROM qkit.rate_limits
    WHERE key = p_key
      AND window_start = to_timestamp(
            floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds
          )
      AND count >= p_limit
  );
$$;

REVOKE ALL ON FUNCTION qkit.rate_limit_reached(text, int, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION qkit.rate_limit_reached(text, int, int) TO service_role;
