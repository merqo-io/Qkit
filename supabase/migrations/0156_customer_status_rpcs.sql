-- The customer status page polls every few seconds per open phone. These two
-- functions turn that poll into one call, and stop it reading all of today's
-- orders of a booth to work out one ticket number.
--
-- SAFE TO APPLY before or after the app code. The code that calls these
-- functions falls back to plain table reads while they are missing, and code
-- from before it never calls them. This file only adds objects. Apply by hand.
--
-- The index is built without CONCURRENTLY, so writes to qkit.orders wait while
-- it builds. Apply outside a busy service.
--
-- Rollback (the app returns to the table reads on its own):
--   DROP FUNCTION IF EXISTS qkit.customer_order_status(uuid, text, uuid, boolean, timestamptz);
--   DROP FUNCTION IF EXISTS qkit.booth_first_order_numbers(uuid[], timestamptz, jsonb);
--   DROP INDEX IF EXISTS qkit.orders_booth_open_idx;

CREATE INDEX IF NOT EXISTS orders_booth_open_idx
  ON qkit.orders (booth_id, id)
  WHERE status NOT IN ('completed', 'cancelled');

-- NULL when booth, number and token match no order. Returns raw inputs only:
-- the queue ranking and the averaging stay in TypeScript, shared with the
-- fallback reads. No token, customer or item data leaves the function.
CREATE OR REPLACE FUNCTION qkit.customer_order_status(
  p_booth_id         uuid,
  p_order_number     text,
  p_token            uuid,
  p_include_estimate boolean,
  p_active_since     timestamptz
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = qkit
AS $$
  SELECT jsonb_build_object('status', t.status) || CASE
    WHEN p_include_estimate THEN jsonb_build_object(
      'target', jsonb_build_object(
        'id', t.id,
        'status', t.status,
        'created_at', t.created_at,
        'priority_bumped_at', t.priority_bumped_at
      ),
      'active', (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
          'id', o.id,
          'status', o.status,
          'created_at', o.created_at,
          'priority_bumped_at', o.priority_bumped_at
        )), '[]'::jsonb)
        FROM qkit.orders o
        WHERE o.booth_id = p_booth_id
          -- Spelled like the orders_booth_open_idx predicate so it is used.
          AND o.status NOT IN ('completed', 'cancelled')
          AND o.status IN ('pending', 'confirmed', 'preparing', 'ready')
          AND (o.payment_status <> 'pending' OR o.source <> 'qr')
          AND o.created_at >= p_active_since
      ),
      'recent', (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
          'status', r.status,
          'created_at', r.created_at,
          'ready_at', r.ready_at
        )), '[]'::jsonb)
        FROM (
          SELECT o.status, o.created_at, o.ready_at
          FROM qkit.orders o
          WHERE o.booth_id = p_booth_id AND o.status = 'completed'
          ORDER BY o.created_at DESC
          LIMIT 20
        ) r
      ),
      'board_settings', (
        SELECT v.board_settings
        FROM qkit.booths b
        JOIN qkit.vendors v ON v.id = b.vendor_id
        WHERE b.id = p_booth_id
      )
    )
    ELSE '{}'::jsonb
  END
  FROM qkit.orders t
  WHERE t.booth_id = p_booth_id
    AND t.order_number = p_order_number
    AND t.access_token = p_token;
$$;

REVOKE ALL ON FUNCTION qkit.customer_order_status(uuid, text, uuid, boolean, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION qkit.customer_order_status(uuid, text, uuid, boolean, timestamptz)
  TO service_role;

-- The lowest order_number per booth since p_day_start ("start" null), and in
-- each "Start new service" window: from that start up to the booth's next one.
-- p_service_starts is {booth_id: [start, ...]} with whole-millisecond,
-- distinct starts, echoed back as given. Must rank like accumulateBaseline in
-- src/lib/numbering-baselines.ts: numerically, rows without a number ignored.
-- Every caller uses the service client, so no other role is granted.
CREATE OR REPLACE FUNCTION qkit.booth_first_order_numbers(
  p_booth_ids      uuid[],
  p_day_start      timestamptz,
  p_service_starts jsonb
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = qkit
AS $$
  WITH windows AS (
    SELECT DISTINCT
      ids.booth_id,
      NULL::text AS start,
      p_day_start AS from_at,
      NULL::timestamptz AS to_at
    FROM unnest(p_booth_ids) AS ids(booth_id)
    UNION ALL
    SELECT
      s.booth_id,
      s.start,
      s.start::timestamptz,
      lead(s.start::timestamptz)
        OVER (PARTITION BY s.booth_id ORDER BY s.start::timestamptz)
    FROM (
      SELECT e.key::uuid AS booth_id, v.start
      FROM jsonb_each(p_service_starts) AS e
      CROSS JOIN LATERAL jsonb_array_elements_text(e.value) AS v(start)
    ) s
    WHERE s.booth_id = ANY (p_booth_ids)
  )
  -- One jsonb value, so PostgREST's row cap cannot truncate the answer.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'booth_id', w.booth_id,
    'start', w.start,
    'first', f.order_number
  )), '[]'::jsonb)
  FROM windows w
  CROSS JOIN LATERAL (
    SELECT o.order_number
    FROM qkit.orders o
    WHERE o.booth_id = w.booth_id
      AND o.created_at >= p_day_start
      AND o.created_at >= w.from_at
      AND (w.to_at IS NULL OR o.created_at < w.to_at)
      AND o.order_number IS NOT NULL
    ORDER BY
      CASE WHEN o.order_number ~ '^[0-9]+$' THEN o.order_number::numeric END
        NULLS LAST,
      o.order_number,
      o.id
    LIMIT 1
  ) f;
$$;

REVOKE ALL ON FUNCTION qkit.booth_first_order_numbers(uuid[], timestamptz, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION qkit.booth_first_order_numbers(uuid[], timestamptz, jsonb)
  TO service_role;
