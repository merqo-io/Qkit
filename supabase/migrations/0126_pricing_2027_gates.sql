-- 2027 pricing, database side.
--
-- 1. The Starter tier is gone: existing starter rows become qkit (the paid
--    tier) and the CHECK admits only free and qkit.
-- 2. Free menu caps (0114) keep blocking growth but no longer block shrinking
--    or editing: a vendor downgraded while over the caps can still toggle
--    availability, rename or delete items.
-- 3. Daily item limit, per-item sold-out limits and opening hours are Pro
--    settings. They bind only while the vendor is entitled (qkit tier or a
--    running Event Pass); on Free they are ignored so Free never blocks a sale.
--    Stored values stay untouched and apply again on upgrade. Manual pause is
--    booths.is_active, checked through booth_servable, and is not affected.
--
-- Every function below is redefined with the signature, SECURITY mode and
-- search_path of its latest version; CREATE OR REPLACE keeps existing grants.
-- Bodies are otherwise unchanged except for the gate, so the customer-facing
-- remaining/left/hours values agree with what place_order enforces.

UPDATE qkit.vendor_entitlements SET tier = 'qkit' WHERE tier = 'starter';

ALTER TABLE qkit.vendor_entitlements
  DROP CONSTRAINT vendor_entitlements_tier_check;
ALTER TABLE qkit.vendor_entitlements
  ADD CONSTRAINT vendor_entitlements_tier_check CHECK (tier IN ('free', 'qkit'));

-- Merqo may still push the retired starter tier while it rolls out the same
-- change; it maps to qkit here so the cache never rejects a push. Otherwise as 0112.
CREATE OR REPLACE FUNCTION qkit.apply_vendor_entitlement(
  p_vendor               UUID,
  p_tier                 TEXT,
  p_founder              BOOLEAN,
  p_stats_window         TEXT,
  p_event_pass_starts_at TIMESTAMPTZ,
  p_event_pass_ends_at   TIMESTAMPTZ,
  p_valid_until          TIMESTAMPTZ,
  p_issued_at            TIMESTAMPTZ
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE
SET search_path = ''
AS $$
DECLARE
  v_written UUID;
BEGIN
  INSERT INTO qkit.vendor_entitlements AS e (
    vendor_id, tier, founder, stats_window,
    event_pass_starts_at, event_pass_ends_at, valid_until, issued_at, updated_at
  ) VALUES (
    p_vendor, CASE WHEN p_tier = 'starter' THEN 'qkit' ELSE p_tier END, p_founder, p_stats_window,
    p_event_pass_starts_at, p_event_pass_ends_at, p_valid_until, p_issued_at, pg_catalog.now()
  )
  ON CONFLICT (vendor_id) DO UPDATE SET
    tier = EXCLUDED.tier,
    founder = EXCLUDED.founder,
    stats_window = EXCLUDED.stats_window,
    event_pass_starts_at = EXCLUDED.event_pass_starts_at,
    event_pass_ends_at = EXCLUDED.event_pass_ends_at,
    valid_until = EXCLUDED.valid_until,
    issued_at = EXCLUDED.issued_at,
    updated_at = pg_catalog.now()
  WHERE EXCLUDED.issued_at > e.issued_at
  RETURNING e.vendor_id INTO v_written;
  RETURN v_written IS NOT NULL;
END;
$$;

-- The single predicate for Pro-only settings. A booth that does not exist is
-- not gated on, so the answer is false rather than NULL.
CREATE FUNCTION qkit.booth_pro_gates_active(p_booth_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT qkit.vendor_entitled(b.vendor_id)
       FROM qkit.booths b WHERE b.id = p_booth_id),
    false
  );
$$;

REVOKE ALL ON FUNCTION qkit.booth_pro_gates_active(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION qkit.booth_pro_gates_active(UUID) TO service_role;

-- Menu caps: growth past 6 items or 3 option groups per item is rejected. On
-- UPDATE of the same vendor's booth, a menu that is not larger than the stored
-- one and gives no item more option groups than the same item (matched by id)
-- already had is accepted even above the caps. Only growth is blocked, so swapping
-- one item for another at the same count is allowed.
CREATE OR REPLACE FUNCTION qkit.enforce_menu_caps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE
SET search_path = ''
AS $$
DECLARE
  v_items JSONB := NEW.menu_items;
  v_old JSONB;
  v_relaxed BOOLEAN;
BEGIN
  IF pg_catalog.jsonb_typeof(v_items) <> 'array' THEN
    RETURN NEW;
  END IF;
  IF NOT qkit.vendor_has_free_caps(NEW.vendor_id) THEN
    RETURN NEW;
  END IF;

  v_relaxed := TG_OP = 'UPDATE' AND NEW.vendor_id = OLD.vendor_id;
  IF v_relaxed THEN
    v_old := OLD.menu_items;
    v_relaxed := pg_catalog.jsonb_typeof(v_old) = 'array';
  END IF;

  IF pg_catalog.jsonb_array_length(v_items) > 6
     AND NOT (v_relaxed
              AND pg_catalog.jsonb_array_length(v_items)
                  <= pg_catalog.jsonb_array_length(v_old)) THEN
    RAISE EXCEPTION 'free plan menu item limit exceeded'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(v_items) AS mi
    WHERE pg_catalog.jsonb_typeof(mi -> 'option_groups') = 'array'
      AND pg_catalog.jsonb_array_length(mi -> 'option_groups') > 3
      AND NOT (
        v_relaxed
        AND mi ->> 'id' IS NOT NULL
        AND pg_catalog.jsonb_array_length(mi -> 'option_groups') <= COALESCE((
          SELECT pg_catalog.max(pg_catalog.jsonb_array_length(oi -> 'option_groups'))
          FROM pg_catalog.jsonb_array_elements(v_old) AS oi
          WHERE oi ->> 'id' = mi ->> 'id'
            AND pg_catalog.jsonb_typeof(oi -> 'option_groups') = 'array'
        ), 0)
      )
  ) THEN
    RAISE EXCEPTION 'free plan option group limit exceeded'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

-- Per-item sold-out limits: no limits on a vendor that is not entitled.
-- Everything but the gate is as in 0120.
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

-- Daily item limit shown to customers: NULL (no cap) when not entitled.
CREATE OR REPLACE FUNCTION qkit.booth_cups_left(p_booth_id uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = qkit
AS $$
  SELECT GREATEST(b.daily_cup_cap - qkit.booth_cups_today(b.id), 0)
  FROM qkit.booths b
  WHERE b.id = p_booth_id
    AND b.daily_cup_cap IS NOT NULL
    AND qkit.booth_pro_gates_active(b.id);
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

CREATE OR REPLACE FUNCTION qkit.hold_cart(p_booth_id uuid, p_session uuid, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = qkit
AS $$
DECLARE
  b qkit.booths;
  v_avail jsonb;
  v_budget int;
  v_counted_left int;
  v_counted int := 0;
  v_excluded text[];
  v_grant jsonb := '{}'::jsonb;
  v_total int := 0;
  v_take int;
  r record;
BEGIN
  SELECT * INTO b FROM qkit.booths WHERE id = p_booth_id;
  IF NOT FOUND OR p_session IS NULL THEN
    RETURN NULL;
  END IF;

  IF (b.daily_cup_cap IS NULL OR NOT qkit.booth_pro_gates_active(b.id))
     AND qkit.booth_remaining_stock(b.id) = '{}'::jsonb THEN
    RETURN qkit.booth_availability(b.id, p_session);
  END IF;

  IF NOT qkit.check_rate_limit('hold:booth:' || b.id::text, 180, 60) THEN
    RETURN qkit.booth_availability(b.id, p_session);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('qkit.cart_hold:' || b.id::text));

  DELETE FROM qkit.cart_holds WHERE booth_id = b.id AND expires_at <= now();

  v_avail := qkit.booth_availability(b.id, p_session);
  v_excluded := qkit.booth_limit_excluded_ids(b.menu_items);
  v_budget := LEAST(COALESCE(b.max_items_per_order, 50), 50);
  v_counted_left := (v_avail->>'left')::int;

  IF jsonb_typeof(p_items) = 'array' AND jsonb_array_length(p_items) <= 50 THEN
    -- Pooled per menu item, like the stock counter. A line that is not a
    -- whole-number quantity of an item on this booth's menu is ignored
    -- rather than raised on: a hold is advisory, and a malformed basket
    -- should cost the caller their hold, not an error page.
    FOR r IN
      SELECT it->>'menuItemId' AS id,
             SUM(LEAST(GREATEST((it->>'quantity')::numeric, 0), 50))::int AS want
      FROM jsonb_array_elements(p_items) AS it
      WHERE jsonb_typeof(it) = 'object'
        AND jsonb_typeof(it->'quantity') = 'number'
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(b.menu_items) AS mi
          WHERE mi->>'id' = it->>'menuItemId'
        )
      GROUP BY it->>'menuItemId'
      ORDER BY it->>'menuItemId'
    LOOP
      v_take := LEAST(r.want, v_budget - v_total);
      IF v_counted_left IS NOT NULL AND NOT (r.id = ANY (v_excluded)) THEN
        v_take := LEAST(v_take, v_counted_left - v_counted);
      END IF;
      IF v_avail->'remaining' ? r.id THEN
        v_take := LEAST(v_take, (v_avail->'remaining'->>r.id)::int);
      END IF;
      IF v_take > 0 THEN
        v_grant := v_grant || jsonb_build_object(r.id, v_take);
        v_total := v_total + v_take;
        IF NOT (r.id = ANY (v_excluded)) THEN
          v_counted := v_counted + v_take;
        END IF;
      END IF;
    END LOOP;
  END IF;

  IF v_total = 0 THEN
    DELETE FROM qkit.cart_holds WHERE booth_id = b.id AND session_id = p_session;
  ELSE
    INSERT INTO qkit.cart_holds (booth_id, session_id, items, qty, expires_at)
    VALUES (b.id, p_session, v_grant, v_total, now() + interval '5 minutes')
    ON CONFLICT (booth_id, session_id)
    DO UPDATE SET items = EXCLUDED.items,
                  qty = EXCLUDED.qty,
                  expires_at = EXCLUDED.expires_at;
  END IF;

  RETURN v_avail;
END;
$$;

CREATE OR REPLACE FUNCTION qkit.get_booth_for_order(p_short_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = qkit
AS $$
DECLARE
  b qkit.booths;
  v_social jsonb;
  safe_menu jsonb;
BEGIN
  SELECT * INTO b FROM qkit.booths WHERE short_code = p_short_code;
  IF NOT FOUND THEN
    RETURN NULL;  -- unresolved / rotated-away code
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'merqo' AND table_name = 'vendor_profile'
  ) THEN
    SELECT social_links INTO v_social FROM merqo.vendor_profile WHERE vendor_id = b.vendor_id;
  END IF;

  -- Strip cost_cents from every menu item; keep only available items.
  SELECT COALESCE(jsonb_agg(
    CASE WHEN jsonb_typeof(mi->'option_groups') = 'array' THEN
      jsonb_set(mi - 'cost_cents', '{option_groups}', (
        SELECT COALESCE(jsonb_agg(
          CASE WHEN jsonb_typeof(g->'choices') = 'array' THEN
            jsonb_set(g, '{choices}', (
              SELECT COALESCE(jsonb_agg(c - 'cost_delta_cents'), '[]'::jsonb)
              FROM jsonb_array_elements(g->'choices') AS c
            ))
          ELSE g END
        ), '[]'::jsonb)
        FROM jsonb_array_elements(mi->'option_groups') AS g
      ))
    ELSE mi - 'cost_cents' END
  ), '[]'::jsonb)
  INTO safe_menu
  FROM jsonb_array_elements(b.menu_items) AS mi
  WHERE COALESCE((mi->>'available')::boolean, true);

  RETURN jsonb_build_object(
    'booth_id',        b.id,
    'name',            b.name,
    'image_url',       b.image_url,
    'hours',           CASE WHEN qkit.booth_pro_gates_active(b.id) THEN b.hours END,
    'is_active',       b.is_active,
    'servable',        qkit.booth_servable(b.id),
    'menu_items',      safe_menu,
    'menu_categories', b.menu_categories,
    'remaining',       qkit.booth_remaining_stock(b.id),
    'social_links',    COALESCE(b.social_links, v_social, '{}'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION qkit.place_order(
  p_short_code      text,
  p_customer_name   text,
  p_items           jsonb,
  p_idempotency_key uuid,
  p_customer_phone  text DEFAULT NULL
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
    status, payment_status, payment_method_kind, idempotency_key
  ) VALUES (
    b.id, v_number, p_customer_name, v_priced, v_total,
    (CASE WHEN v_expects_payment OR v_needs_accept THEN 'pending' ELSE 'preparing' END)::qkit.order_status,
    (CASE WHEN v_expects_payment THEN 'pending' ELSE 'not_required' END)::qkit.payment_status,
    CASE WHEN v_expects_payment THEN v_payment_kind ELSE NULL END,
    p_idempotency_key
  )
  ON CONFLICT (booth_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
  RETURNING access_token INTO v_token;

  IF NOT FOUND THEN
    -- Lost the idempotency race: another request inserted first. Return its row.
    SELECT order_number, access_token INTO v_number, v_token
    FROM qkit.orders
    WHERE booth_id = b.id AND idempotency_key = p_idempotency_key;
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
