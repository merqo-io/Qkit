-- Vendor discount codes (Pro / Event Pass). Customers never read the table:
-- the order page checks a code through preview_discount and place_order
-- re-resolves and redeems it inside the order transaction, so the client total
-- is never trusted. Money is integer cents like orders.total_cents; a fixed
-- code's `value` is in dollars and a percent code's is 1-100.
-- orders.total_cents stays the amount owed (already discounted) so payment,
-- stats and the printed ticket agree; discount_cents records what was taken off.

CREATE TABLE qkit.discount_codes (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id  UUID        NOT NULL DEFAULT auth.uid()
                         REFERENCES qkit.vendors(id) ON DELETE CASCADE,
  code       TEXT        NOT NULL CHECK (code ~ '^[A-Z0-9_-]{3,24}$'),
  kind       TEXT        NOT NULL CHECK (kind IN ('percent', 'fixed')),
  value      NUMERIC(10, 2) NOT NULL CHECK (value > 0),
  expires_at TIMESTAMPTZ,
  max_uses   INTEGER     CHECK (max_uses IS NULL OR max_uses > 0),
  uses       INTEGER     NOT NULL DEFAULT 0 CHECK (uses >= 0),
  active     BOOLEAN     NOT NULL DEFAULT true,
  source_ref TEXT        UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (vendor_id, code),
  CHECK (kind <> 'percent' OR value BETWEEN 1 AND 100)
);

ALTER TABLE qkit.discount_codes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON qkit.discount_codes FROM anon, authenticated;
GRANT SELECT, DELETE ON qkit.discount_codes TO authenticated;
GRANT INSERT (vendor_id, code, kind, value, expires_at, max_uses)
  ON qkit.discount_codes TO authenticated;
GRANT UPDATE (active) ON qkit.discount_codes TO authenticated;
GRANT ALL ON qkit.discount_codes TO service_role;

-- vendor_entitled is not callable by authenticated; this wrapper only answers
-- for the caller themself.
CREATE FUNCTION qkit.can_create_discount_codes()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(qkit.vendor_entitled((SELECT auth.uid())), false);
$$;

REVOKE ALL ON FUNCTION qkit.can_create_discount_codes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION qkit.can_create_discount_codes() TO authenticated;

CREATE POLICY "discount_codes_select_own" ON qkit.discount_codes
  FOR SELECT TO authenticated
  USING (vendor_id = (SELECT auth.uid()));

CREATE POLICY "discount_codes_insert_entitled" ON qkit.discount_codes
  FOR INSERT TO authenticated
  WITH CHECK (vendor_id = (SELECT auth.uid()) AND qkit.can_create_discount_codes());

CREATE POLICY "discount_codes_update_own" ON qkit.discount_codes
  FOR UPDATE TO authenticated
  USING (vendor_id = (SELECT auth.uid()))
  WITH CHECK (vendor_id = (SELECT auth.uid()));

CREATE POLICY "discount_codes_delete_own" ON qkit.discount_codes
  FOR DELETE TO authenticated
  USING (vendor_id = (SELECT auth.uid()));

ALTER TABLE qkit.orders
  ADD COLUMN discount_code  TEXT,
  ADD COLUMN discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0);

-- Validates a code and prices it against a subtotal. A vendor's own codes bind
-- only while entitled; reward codes (source_ref set) are issued by loopkit and
-- stay valid regardless of the vendor's tier. The discount never exceeds the
-- subtotal, so a total cannot go negative.
CREATE FUNCTION qkit.resolve_discount(p_vendor UUID, p_code TEXT, p_subtotal_cents INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
DECLARE
  d qkit.discount_codes;
  v_cents INTEGER;
BEGIN
  SELECT * INTO d FROM qkit.discount_codes
  WHERE vendor_id = p_vendor AND code = upper(trim(p_code));

  IF NOT FOUND OR NOT d.active OR p_subtotal_cents <= 0
     OR (d.source_ref IS NULL AND NOT qkit.vendor_entitled(p_vendor)) THEN
    RAISE EXCEPTION 'DISCOUNT_INVALID: code not valid';
  END IF;
  IF d.expires_at IS NOT NULL AND d.expires_at <= now() THEN
    RAISE EXCEPTION 'DISCOUNT_EXPIRED: code expired';
  END IF;
  IF d.max_uses IS NOT NULL AND d.uses >= d.max_uses THEN
    RAISE EXCEPTION 'DISCOUNT_USED_UP: code used up';
  END IF;

  IF d.kind = 'percent' THEN
    v_cents := floor(p_subtotal_cents * d.value / 100)::int;
  ELSE
    v_cents := round(d.value * 100)::int;
  END IF;

  RETURN jsonb_build_object(
    'id', d.id,
    'code', d.code,
    'discount_cents', LEAST(GREATEST(v_cents, 0), p_subtotal_cents));
END;
$$;

REVOKE ALL ON FUNCTION qkit.resolve_discount(UUID, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION qkit.resolve_discount(UUID, TEXT, INTEGER) TO service_role;

-- Customer-facing check from the order page's "Have a code?" field. Only prices
-- the code; place_order is what redeems it.
CREATE FUNCTION qkit.preview_discount(p_short_code TEXT, p_code TEXT, p_subtotal_cents INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE
SET search_path = ''
AS $$
DECLARE
  v_booth_id UUID;
  v_vendor UUID;
BEGIN
  SELECT id, vendor_id INTO v_booth_id, v_vendor
  FROM qkit.booths WHERE short_code = p_short_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_EXPIRED: unknown code';
  END IF;

  IF NOT qkit.check_rate_limit('discount:booth:' || v_booth_id::text, 60, 60) THEN
    RAISE EXCEPTION 'ORDER_RATE_LIMITED: code checks';
  END IF;

  BEGIN
    RETURN qkit.resolve_discount(v_vendor, p_code, p_subtotal_cents) - 'id';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM LIKE 'DISCOUNT_%' THEN
        RAISE EXCEPTION 'DISCOUNT_INVALID: code not valid';
      END IF;
      RAISE;
  END;
END;
$$;

-- Service role only: the checkout action rate-limits per IP first, so a caller
-- cannot enumerate codes or drain the booth bucket by calling this directly.
REVOKE ALL ON FUNCTION qkit.preview_discount(TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION qkit.preview_discount(TEXT, TEXT, INTEGER) TO service_role;

-- Single-use reward code for loopkit. Idempotent on p_source_ref so a retried
-- redemption hands back the same code instead of minting another.
CREATE FUNCTION qkit.issue_reward_code(
  p_vendor     UUID,
  p_kind       TEXT,
  p_value      NUMERIC,
  p_expires_at TIMESTAMPTZ DEFAULT NULL,
  p_source_ref TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE
SET search_path = ''
AS $$
DECLARE
  v_code TEXT;
  v_attempt INTEGER := 0;
BEGIN
  IF p_source_ref IS NOT NULL THEN
    SELECT code INTO v_code FROM qkit.discount_codes WHERE source_ref = p_source_ref;
    IF FOUND THEN RETURN v_code; END IF;
  END IF;

  LOOP
    v_attempt := v_attempt + 1;
    v_code := 'LK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    BEGIN
      INSERT INTO qkit.discount_codes
        (vendor_id, code, kind, value, expires_at, max_uses, source_ref)
      VALUES (p_vendor, v_code, p_kind, p_value, p_expires_at, 1, p_source_ref)
      ON CONFLICT (source_ref) DO NOTHING;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_attempt >= 5 THEN RAISE; END IF;
    END;
  END LOOP;

  IF p_source_ref IS NOT NULL THEN
    SELECT code INTO v_code FROM qkit.discount_codes WHERE source_ref = p_source_ref;
  END IF;
  RETURN v_code;
END;
$$;

REVOKE ALL ON FUNCTION qkit.issue_reward_code(UUID, TEXT, NUMERIC, TIMESTAMPTZ, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION qkit.issue_reward_code(UUID, TEXT, NUMERIC, TIMESTAMPTZ, TEXT)
  TO service_role;

-- place_order gains p_discount_code. The old five-argument signature is dropped
-- so PostgREST named-argument calls cannot match two overloads.
DROP FUNCTION qkit.place_order(text, text, jsonb, uuid, text);

CREATE FUNCTION qkit.place_order(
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
        'access_token', v_existing_token);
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

    v_priced := v_priced || jsonb_build_array(
      (line - 'price_cents' - 'cost_cents' - 'name')
      || jsonb_build_object('name', menu_item->>'name')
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
    v_discount := qkit.resolve_discount(b.vendor_id, p_discount_code, v_total);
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

  INSERT INTO qkit.orders (
    booth_id, order_number, customer_name, items, total_cents,
    status, payment_status, payment_method_kind, idempotency_key,
    discount_code, discount_cents
  ) VALUES (
    b.id, v_number, p_customer_name, v_priced, v_total,
    (CASE WHEN v_expects_payment OR v_needs_accept THEN 'pending' ELSE 'preparing' END)::qkit.order_status,
    (CASE WHEN v_expects_payment THEN 'pending' ELSE 'not_required' END)::qkit.payment_status,
    CASE WHEN v_expects_payment THEN v_payment_kind ELSE NULL END,
    p_idempotency_key,
    v_discount->>'code', v_discount_cents
  )
  ON CONFLICT (booth_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
  RETURNING access_token INTO v_token;

  IF NOT FOUND THEN
    -- Lost the idempotency race: another request inserted first. Return its row.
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
    'access_token', v_token);
END;
$$;

REVOKE ALL ON FUNCTION qkit.place_order(text, text, jsonb, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION qkit.place_order(text, text, jsonb, uuid, text, text) TO anon, authenticated;

-- A cancelled order (including the stale-payment sweep) gives its code use back.
CREATE FUNCTION qkit.release_discount_use()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE qkit.discount_codes
  SET uses = greatest(uses - 1, 0)
  WHERE vendor_id = (SELECT vendor_id FROM qkit.booths WHERE id = NEW.booth_id)
    AND code = NEW.discount_code;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION qkit.release_discount_use() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER orders_release_discount_use
AFTER UPDATE OF status ON qkit.orders
FOR EACH ROW
WHEN (NEW.status = 'cancelled' AND OLD.status <> 'cancelled' AND NEW.discount_code IS NOT NULL)
EXECUTE FUNCTION qkit.release_discount_use();
