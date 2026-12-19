-- Test orders: a vendor can drop a free order on their own board to see it
-- arrive before going live. The order is a real row, so every reader that
-- feeds billing, limits or stock must ignore it: is_test is the one flag they
-- all check. Only place_walkup_order can set it (its caller must own the
-- booth); qkit.place_order never writes the column, so a customer cannot
-- create one. Apply after 0151.

ALTER TABLE qkit.orders ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;

-- Test orders hold no stock.
CREATE OR REPLACE FUNCTION qkit.booth_remaining_stock(p_booth_id UUID)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = qkit
AS $$
  WITH caps AS (
    SELECT mi->>'id' AS menu_item_id, (mi->>'stock')::INT AS stock
    FROM qkit.booths b
    CROSS JOIN LATERAL jsonb_array_elements(b.menu_items) AS mi
    WHERE b.id = p_booth_id
      AND qkit.booth_pro_gates_active(b.id)
      AND jsonb_typeof(mi->'stock') = 'number'
  ),
  sold AS (
    SELECT q.menu_item_id, SUM(q.qty)::INT AS qty
    FROM qkit.orders o
    CROSS JOIN LATERAL qkit.order_item_quantities(o.items) AS q
    WHERE o.booth_id = p_booth_id
      AND o.status <> 'cancelled'
      AND NOT o.is_test
      AND o.created_at >= GREATEST(
            date_trunc('day', now() AT TIME ZONE 'Asia/Singapore')
              AT TIME ZONE 'Asia/Singapore',
            (SELECT b.cap_reset_at FROM qkit.booths b WHERE b.id = p_booth_id)
          )
    GROUP BY q.menu_item_id
  )
  SELECT COALESCE(
    jsonb_object_agg(
      caps.menu_item_id,
      GREATEST(caps.stock - COALESCE(s.qty, 0), 0)
    ),
    '{}'::JSONB
  )
  FROM caps
  LEFT JOIN sold s ON s.menu_item_id = caps.menu_item_id;
$$;

-- Test orders do not count toward the daily item limit.
CREATE OR REPLACE FUNCTION qkit.booth_cups_today(p_booth_id uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = qkit
AS $$
  SELECT COALESCE(SUM(GREATEST((item->>'quantity')::int, 0)), 0)::int
  FROM qkit.orders o,
       jsonb_array_elements(o.items) AS item
  WHERE o.booth_id = p_booth_id
    AND o.status <> 'cancelled'
    AND NOT o.is_test
    AND o.created_at >= GREATEST(
          date_trunc('day', now() AT TIME ZONE 'Asia/Singapore')
            AT TIME ZONE 'Asia/Singapore',
          (SELECT b.cap_reset_at FROM qkit.booths b WHERE b.id = p_booth_id)
        )
    AND NOT COALESCE(
          item->>'menuItemId' = ANY (
            qkit.booth_limit_excluded_ids(
              (SELECT b.menu_items FROM qkit.booths b WHERE b.id = p_booth_id))),
          false);
$$;

CREATE OR REPLACE FUNCTION qkit.enforce_daily_cup_cap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = qkit
AS $$
DECLARE
  v_cap int;
  v_reset_at timestamptz;
  v_excluded text[];
  v_used int;
  v_adding int;
BEGIN
  IF NEW.is_test THEN
    RETURN NEW;
  END IF;

  SELECT daily_cup_cap, cap_reset_at, qkit.booth_limit_excluded_ids(menu_items)
  INTO v_cap, v_reset_at, v_excluded
  FROM qkit.booths WHERE id = NEW.booth_id;
  IF v_cap IS NULL OR NOT qkit.booth_pro_gates_active(NEW.booth_id) THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('qkit.cup_cap:' || NEW.booth_id::text));

  SELECT COALESCE(SUM(GREATEST((item->>'quantity')::int, 0)), 0)::int
  INTO v_adding
  FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb)) AS item
  WHERE NOT COALESCE(item->>'menuItemId' = ANY (v_excluded), false);

  -- Counted inline rather than through qkit.booth_cups_today, which is STABLE
  -- and so would answer from the firing statement's snapshot: that snapshot
  -- predates the advisory lock, so an order that committed while this
  -- transaction waited for the lock would be invisible and the cap would be
  -- overshot by exactly the race the lock is there to prevent. This trigger
  -- function is VOLATILE, so its own query takes a fresh snapshot under
  -- READ COMMITTED.
  SELECT COALESCE(SUM(GREATEST((item->>'quantity')::int, 0)), 0)::int
  INTO v_used
  FROM qkit.orders o,
       jsonb_array_elements(o.items) AS item
  WHERE o.booth_id = NEW.booth_id
    AND o.status <> 'cancelled'
    AND NOT o.is_test
    AND o.created_at >= GREATEST(
          date_trunc('day', now() AT TIME ZONE 'Asia/Singapore')
            AT TIME ZONE 'Asia/Singapore',
          v_reset_at
        )
    AND NOT COALESCE(item->>'menuItemId' = ANY (v_excluded), false);

  IF v_used + v_adding > v_cap THEN
    RAISE EXCEPTION 'ORDER_CAP_REACHED: % of % cups served today, order asks for %',
      v_used, v_cap, v_adding;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION qkit.orders_stock_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = qkit
AS $$
BEGIN
  IF NEW.is_test THEN
    RETURN NULL;
  END IF;
  IF (TG_OP = 'INSERT') THEN
    IF NEW.status <> 'cancelled' THEN
      PERFORM qkit.apply_order_stock_delta(NEW.booth_id, NEW.items, 1);
    END IF;
  ELSIF (TG_OP = 'UPDATE') THEN
    -- Only status transitions in/out of 'cancelled' change sold counts.
    IF OLD.status <> 'cancelled' AND NEW.status = 'cancelled' THEN
      PERFORM qkit.apply_order_stock_delta(NEW.booth_id, NEW.items, -1);
    ELSIF OLD.status = 'cancelled' AND NEW.status <> 'cancelled' THEN
      PERFORM qkit.apply_order_stock_delta(NEW.booth_id, NEW.items, 1);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

-- Event Pass top-ups are billed from this count, so test orders must not add to it.
CREATE OR REPLACE FUNCTION qkit.vendor_cups_between(
  p_vendor_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = qkit
AS $$
  SELECT COALESCE(SUM(GREATEST((item->>'quantity')::int, 0)), 0)::int
  FROM qkit.orders o
  JOIN qkit.booths b ON b.id = o.booth_id,
       jsonb_array_elements(o.items) AS item
  WHERE b.vendor_id = p_vendor_id
    AND o.status <> 'cancelled'
    AND NOT o.is_test
    AND o.payment_status <> 'pending'
    AND o.created_at >= p_from
    AND o.created_at < p_to;
$$;

-- The six-argument signature is dropped so PostgREST sees one function, not an
-- overload pair. The vendor_id = auth.uid() check and the grant to
-- authenticated only carry over; p_is_test also forces payment_status to
-- not_required so a test never owes or settles money.
DROP FUNCTION qkit.place_walkup_order(uuid, text, jsonb, boolean, text, text);

CREATE FUNCTION qkit.place_walkup_order(
  p_booth_id      uuid,
  p_customer_name text,
  p_items         jsonb,
  p_paid          boolean DEFAULT false,
  p_customer_phone text DEFAULT NULL,
  p_discount_code text DEFAULT NULL,
  p_is_test       boolean DEFAULT false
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
BEGIN
  IF p_customer_name IS NULL OR length(trim(p_customer_name)) = 0 THEN
    RAISE EXCEPTION 'ORDER_INVALID: name required';
  END IF;

  IF length(p_customer_name) > 100 THEN
    RAISE EXCEPTION 'ORDER_INVALID: name too long';
  END IF;

  SELECT * INTO b FROM qkit.booths
    WHERE id = p_booth_id AND vendor_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_UNAUTHORIZED: not your booth';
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

    v_priced := v_priced || jsonb_build_array(
      (line - 'price_cents' - 'cost_cents' - 'name')
      || jsonb_build_object('name', menu_item->>'name')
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
    discount_code, discount_cents, discount_code_id, discount_label, is_test
  ) VALUES (
    b.id, v_number, p_customer_name, v_priced, v_total,
    'preparing',
    v_payment_status,
    CASE WHEN v_expects_payment THEN v_payment_kind ELSE NULL END,
    CASE WHEN v_payment_status = 'confirmed' THEN now() ELSE NULL END,
    'walkup',
    v_discount->>'code', v_discount_cents, (v_discount->>'id')::uuid, v_discount->>'label',
    p_is_test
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
    'access_token', v_token);
END;
$$;

REVOKE ALL ON FUNCTION qkit.place_walkup_order(uuid, text, jsonb, boolean, text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION qkit.place_walkup_order(uuid, text, jsonb, boolean, text, text, boolean) TO authenticated;
