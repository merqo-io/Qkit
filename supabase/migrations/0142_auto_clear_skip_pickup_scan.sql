-- Auto-clear must not complete orders from booths with self-checkout pickup
-- (booths.pickup_scan_enabled, 0104). Those orders are completed by the
-- customer's scan (or the vendor's Mark Picked Up), not by a timer. Same
-- function as 0097 with one added condition in the ready block; the existing
-- cron job keeps calling it by name, so it is not re-scheduled.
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
    SET status = 'cancelled'
    WHERE payment_status = 'pending'
      AND source = 'qr'
      AND status = 'pending'
      AND created_at < now() - interval '30 minutes'
    RETURNING id
  )
  INSERT INTO qkit.order_status_events (order_id, from_status, to_status)
  SELECT id, 'pending', 'cancelled' FROM swept;

  -- Same rows as sweepReadyOrders, per vendor: ready for longer than that
  -- vendor's board_settings.ready_auto_clear_min. A vendor with the setting
  -- off (null) or absent is skipped. The CASE keeps the cast from ever seeing
  -- a non-number, whatever order the planner evaluates the conditions in.
  -- Booths with self-checkout pickup are skipped: the customer completes the
  -- order by scanning the QR their order page shows only while 'ready', so
  -- clearing it first would hide the QR and leave the kiosk saying
  -- "Already collected."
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
