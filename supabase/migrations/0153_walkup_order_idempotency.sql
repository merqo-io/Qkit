-- A double tap or a retry on bad network must not create two walk-up orders.
-- qkit.place_walkup_order (0152) gains p_idempotency_key, stored in the
-- existing orders.idempotency_key (unique per booth, 0030): a repeat of a key
-- at the same booth returns the first order with "replayed": true and its
-- current status, so the app does not print or notify again and can tell the
-- vendor when that order has since been cancelled. Stored lines are also rebuilt from known
-- keys, with quantity as a number.
--
-- Apply after 0152, by hand, AFTER the app that calls it is live. That app
-- sends p_idempotency_key and, while PostgREST answers PGRST202 (this
-- migration not applied), repeats the call without it; the older app keeps
-- working after this migration because the new argument has a default.

-- The seven-argument signature is dropped so PostgREST sees one function, not
-- an overload pair.
DROP FUNCTION qkit.place_walkup_order(uuid, text, jsonb, boolean, text, text, boolean);

CREATE FUNCTION qkit.place_walkup_order(
  p_booth_id      uuid,
  p_customer_name text,
  p_items         jsonb,
  p_paid          boolean DEFAULT false,
  p_customer_phone text DEFAULT NULL,
  p_discount_code text DEFAULT NULL,
  p_is_test       boolean DEFAULT false,
  p_idempotency_key uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = qkit
AS $$
DECLARE
  b qkit.booths;
  v_seq int;
  v_number text;
  v_token uuid;
  v_total int := 0;
  v_discount jsonb;
  v_discount_cents int := 0;
  v_priced jsonb := '[]'::jsonb;
  v_expects_payment boolean;
  v_payment_kind text;
  v_payment_status qkit.payment_status;
  line jsonb;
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
  v_line jsonb;
  v_existing_number text;
  v_existing_token uuid;
  v_existing_status qkit.order_status;
BEGIN
  IF p_customer_name IS NULL OR length(trim(p_customer_name)) = 0 THEN
    RAISE EXCEPTION 'ORDER_INVALID: name required';
  END IF;

  IF length(p_customer_name) > 100 THEN
    RAISE EXCEPTION 'ORDER_INVALID: name too long';
  END IF;

  -- The row lock makes two sends of the same key take turns, so the second
  -- one finds the first one's order. NO KEY UPDATE is the level the
  -- order_seq update below takes anyway, and does not block order inserts
  -- that only reference the booth.
  SELECT * INTO b FROM qkit.booths
    WHERE id = p_booth_id AND vendor_id = auth.uid()
    FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_UNAUTHORIZED: not your booth';
  END IF;

  -- Ahead of the rate limit, numbering, discount and stock: a replay must
  -- cost nothing.
  IF p_idempotency_key IS NOT NULL THEN
    SELECT order_number, access_token, status
    INTO v_existing_number, v_existing_token, v_existing_status
    FROM qkit.orders
    WHERE booth_id = b.id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'order_number', v_existing_number,
        'booth_id', b.id,
        'access_token', v_existing_token,
        'replayed', true,
        'status', v_existing_status);
    END IF;
  END IF;

  IF NOT qkit.check_rate_limit('walkup:booth:' || b.id::text, 60, 60) THEN
    RAISE EXCEPTION 'ORDER_RATE_LIMITED: booth flood';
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
    -- strict schema, and a direct RPC caller controls every other key.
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

  IF p_is_test THEN
    v_total := 0;
    SELECT COALESCE(jsonb_agg(
      CASE WHEN l ? 'price_cents' THEN l || jsonb_build_object('price_cents', 0) ELSE l END
    ), '[]'::jsonb)
    INTO v_priced
    FROM jsonb_array_elements(v_priced) AS l;
  END IF;

  IF p_discount_code IS NOT NULL AND length(trim(p_discount_code)) > 0 AND v_total > 0 AND NOT p_is_test THEN
    v_discount := qkit.resolve_discount(b.vendor_id, b.id, p_discount_code, v_total, v_priced);
    v_discount_cents := (v_discount->>'discount_cents')::int;
    v_total := v_total - v_discount_cents;
  END IF;

  v_payment_kind := b.payment->>'kind';
  v_expects_payment := NOT p_is_test AND v_payment_kind IS NOT NULL AND v_payment_kind <> 'stripe' AND v_total > 0;
  -- A staff member who already collected payment at the counter can skip
  -- the separate "Confirm payment" tap on the board — same end state
  -- confirmOrderPayment (src/app/dashboard/order-actions.ts) produces, just
  -- reached in one step instead of two.
  v_payment_status := CASE
    WHEN NOT v_expects_payment THEN 'not_required'
    WHEN p_paid THEN 'confirmed'
    ELSE 'pending'
  END;

  UPDATE qkit.booths SET order_seq = order_seq + 1
  WHERE id = b.id RETURNING order_seq INTO v_seq;
  v_number := lpad(v_seq::text, greatest(4, length(v_seq::text)), '0');

  v_remaining := qkit.booth_remaining_stock(b.id);
  FOR r IN SELECT menu_item_id AS id, qty AS want
           FROM qkit.order_item_quantities(v_priced) LOOP
    IF NOT p_is_test AND v_remaining ? r.id AND r.want > (v_remaining->>r.id)::int THEN
      RAISE EXCEPTION 'ORDER_SOLD_OUT: %', r.id;
    END IF;
  END LOOP;

  INSERT INTO qkit.orders (
    booth_id, order_number, customer_name, items, total_cents,
    status, payment_status, payment_method_kind, paid_at, source,
    discount_code, discount_cents, discount_code_id, discount_label, is_test,
    idempotency_key
  ) VALUES (
    b.id, v_number, p_customer_name, v_priced, v_total,
    'preparing',
    v_payment_status,
    CASE WHEN v_expects_payment THEN v_payment_kind ELSE NULL END,
    CASE WHEN v_payment_status = 'confirmed' THEN now() ELSE NULL END,
    'walkup',
    v_discount->>'code', v_discount_cents, (v_discount->>'id')::uuid, v_discount->>'label',
    p_is_test,
    p_idempotency_key
  )
  RETURNING access_token INTO v_token;

  IF v_discount IS NOT NULL THEN
    -- Same atomic redemption as place_order: the conditional UPDATE serializes
    -- racing orders on the code row and the raise rolls back this order insert.
    UPDATE qkit.discount_codes SET uses = uses + 1
    WHERE id = (v_discount->>'id')::uuid
      AND active
      AND (expires_at IS NULL OR expires_at > now())
      AND (max_uses IS NULL OR uses < max_uses);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'DISCOUNT_USED_UP: code no longer available';
    END IF;
  END IF;

  -- Same genuinely-optional, guarded cross-kit customer link as place_order
  -- above — walkup orders share the identical customer-write path (see this
  -- migration's header) so it gets the same treatment.
  IF p_customer_phone IS NOT NULL AND NOT p_is_test THEN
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
    'replayed', false);
END;
$$;

REVOKE ALL ON FUNCTION qkit.place_walkup_order(uuid, text, jsonb, boolean, text, text, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION qkit.place_walkup_order(uuid, text, jsonb, boolean, text, text, boolean, uuid) TO authenticated;
