-- No-show guards for pay-at-counter vendors. A cancelled order used to carry no
-- reason, so a vendor could not tell a customer who never collected from one
-- they turned away, and nothing counted either. cancel_reason records why;
-- the order_status enum is left alone so every status reader keeps working.
-- Rows cancelled before this column existed stay NULL (reason unknown).
ALTER TABLE qkit.orders
  ADD COLUMN cancel_reason text
  CONSTRAINT orders_cancel_reason_check
  CHECK (cancel_reason IN ('vendor', 'no_show', 'expired', 'unpaid'));

-- 0088 narrowed vendor UPDATE to a column allowlist, so the new column needs
-- its own grant for the vendor session client to write it. Row access is still
-- governed by orders_vendor_update; no policy changes.
GRANT UPDATE (cancel_reason) ON qkit.orders TO authenticated;

-- Holds only the rows the expiry branch below looks for, so the five-minute
-- sweep stays proportional to orders in flight (same reasoning as 0098).
CREATE INDEX IF NOT EXISTS orders_counter_pending_created_idx
  ON qkit.orders (created_at)
  WHERE status = 'pending' AND payment_status = 'not_required' AND source = 'qr';

-- Redefines the 0142 sweep: adds the cancel reasons and the expiry branch.
CREATE OR REPLACE FUNCTION qkit.sweep_stale_orders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = qkit
AS $$
BEGIN
  -- Same rows as sweepAbandonedPayments: a customer-placed order still waiting
  -- at the payment step after 30 minutes (ABANDONED_PAYMENT_MS). Cancelling it
  -- returns its stock through the existing orders triggers.
  WITH swept AS (
    UPDATE qkit.orders
    SET status = 'cancelled',
        cancel_reason = 'unpaid'
    WHERE payment_status = 'pending'
      AND source = 'qr'
      AND status = 'pending'
      AND created_at < now() - interval '30 minutes'
    RETURNING id
  )
  INSERT INTO qkit.order_status_events (order_id, from_status, to_status)
  SELECT id, 'pending', 'cancelled' FROM swept;

  -- Same rows as sweepExpiredPendingOrders: a pay-at-counter QR order nobody
  -- accepted (or whose customer never tapped "I'm here") within the vendor's
  -- board_settings.pending_expire_min. A missing key means the default 30; an
  -- explicit null turns expiry off for that vendor. Walk-up orders are entered
  -- by the vendor at the counter, so they never expire. The CASE keeps the cast
  -- from ever seeing a non-number, whatever order the planner evaluates in.
  WITH swept AS (
    UPDATE qkit.orders o
    SET status = 'cancelled',
        cancel_reason = 'expired'
    FROM qkit.booths b
    JOIN qkit.vendors v ON v.id = b.vendor_id
    WHERE b.id = o.booth_id
      AND o.status = 'pending'
      AND o.payment_status = 'not_required'
      AND o.source = 'qr'
      AND o.created_at < now() - make_interval(mins =>
        CASE
          WHEN NOT (coalesce(v.board_settings, '{}'::jsonb) ? 'pending_expire_min') THEN 30
          WHEN jsonb_typeof(v.board_settings->'pending_expire_min') = 'number'
          THEN (v.board_settings->>'pending_expire_min')::numeric::int
        END)
    RETURNING o.id
  )
  INSERT INTO qkit.order_status_events (order_id, from_status, to_status)
  SELECT id, 'pending', 'cancelled' FROM swept;

  -- Same rows as sweepReadyOrders, per vendor: ready for longer than that
  -- vendor's board_settings.ready_auto_clear_min. A vendor with the setting
  -- off (null) or absent is skipped. The CASE keeps the cast from ever seeing
  -- a non-number, whatever order the planner evaluates the conditions in.
  -- Booths with self-checkout pickup are skipped (0142): the customer completes
  -- the order by scanning the QR their order page shows only while 'ready'.
  WITH swept AS (
    UPDATE qkit.orders o
    SET status = 'completed',
        completed_at = now(),
        auto_completed = true
    FROM qkit.booths b
    JOIN qkit.vendors v ON v.id = b.vendor_id
    WHERE b.id = o.booth_id
      AND o.status = 'ready'
      AND NOT b.pickup_scan_enabled
      AND o.ready_at < now() - make_interval(mins =>
        CASE
          WHEN jsonb_typeof(v.board_settings->'ready_auto_clear_min') = 'number'
          THEN (v.board_settings->>'ready_auto_clear_min')::numeric::int
        END)
    RETURNING o.id
  )
  INSERT INTO qkit.order_status_events (order_id, from_status, to_status)
  SELECT id, 'ready', 'completed' FROM swept;
END;
$$;

-- Not callable through the Data API: it acts on every vendor's orders.
REVOKE EXECUTE ON FUNCTION qkit.sweep_stale_orders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION qkit.sweep_stale_orders() TO service_role;
