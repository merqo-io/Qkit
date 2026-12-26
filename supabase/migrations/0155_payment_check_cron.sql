-- The SQL sweep cancelled an unpaid pay-first order after 30 minutes without
-- asking paykit, so one whose payment callback was lost was cancelled although
-- the customer had paid. /api/cron/payment-check asks paykit first; this
-- migration schedules it and makes qkit.sweep_stale_orders wait while it runs.
--
-- Order: safe either way. This file without the code (or without the two Vault
-- entries) leaves no heartbeat, so the sweep behaves as before. The code
-- without this file is never called, and the board's own sweep needs neither.
-- Set-up steps: docs/DEPLOY.md.
--
-- Rollback:
--   SELECT cron.unschedule('qkit-payment-check');
--   re-run the qkit.sweep_stale_orders definition and grants from
--   0143_order_cancel_reason.sql;
--   DROP FUNCTION qkit.request_payment_check();
--   DROP TABLE qkit.job_heartbeats;

-- When each scheduled job last finished well. Written by the server only.
CREATE TABLE IF NOT EXISTS qkit.job_heartbeats (
  job text PRIMARY KEY,
  last_ok_at timestamptz NOT NULL
);
ALTER TABLE qkit.job_heartbeats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON qkit.job_heartbeats FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON qkit.job_heartbeats TO service_role;

-- Redefines the 0143 sweep: only the unpaid branch changes.
CREATE OR REPLACE FUNCTION qkit.sweep_stale_orders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = qkit
AS $$
BEGIN
  -- A customer-placed order still waiting at the payment step. SQL cannot ask
  -- paykit, so while /api/cron/payment-check is alive (it asks, then cancels)
  -- this only catches what it left after 24 hours. Without a heartbeat from the
  -- last 15 minutes it cancels at 30 minutes, so stock is never held for good.
  -- Cancelling returns the stock through the existing orders triggers.
  WITH swept AS (
    UPDATE qkit.orders
    SET status = 'cancelled',
        cancel_reason = 'unpaid'
    WHERE payment_status = 'pending'
      AND source = 'qr'
      AND status = 'pending'
      AND created_at < now() - CASE
        WHEN EXISTS (
          SELECT 1 FROM qkit.job_heartbeats
          WHERE job = 'payment-check'
            AND last_ok_at >= now() - interval '15 minutes'
        ) THEN interval '24 hours'
        ELSE interval '30 minutes'
      END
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

-- Posts to the payment check. The URL and secret live in Vault, set per
-- environment; with either missing, or without Vault or pg_net, this does
-- nothing. Only the owner, which pg_cron runs the job as, may execute it.
CREATE OR REPLACE FUNCTION qkit.request_payment_check()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = qkit
AS $$
DECLARE
  v_url text;
  v_secret text;
BEGIN
  IF to_regclass('vault.decrypted_secrets') IS NULL
     OR to_regnamespace('net') IS NULL THEN
    RETURN;
  END IF;

  SELECT decrypted_secret INTO v_url
  FROM vault.decrypted_secrets WHERE name = 'qkit_payment_check_url';
  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets WHERE name = 'qkit_payment_check_secret';
  IF coalesce(v_url, '') = '' OR coalesce(v_secret, '') = '' THEN
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    timeout_milliseconds := 10000
  );
EXCEPTION WHEN OTHERS THEN
  -- The message text could quote the request, so only the code is logged.
  RAISE WARNING 'qkit.request_payment_check() sent nothing (SQLSTATE %)', SQLSTATE;
END;
$$;

REVOKE EXECUTE ON FUNCTION qkit.request_payment_check()
  FROM PUBLIC, anon, authenticated, service_role;

-- Best-effort, as in 0097: where an extension is unavailable or the role may
-- not enable it, the migration still succeeds and the sweep keeps 30 minutes.
DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_available_extensions WHERE name = 'pg_net'
  ) THEN
    RAISE NOTICE 'pg_net is not available: the payment check is not called';
    RETURN;
  END IF;
  CREATE EXTENSION IF NOT EXISTS pg_net;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_net was not enabled: %', SQLERRM;
END
$do$;

DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron'
  ) THEN
    RAISE NOTICE 'pg_cron is not available: the payment check is not scheduled';
    RETURN;
  END IF;
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.schedule(
    'qkit-payment-check',
    '*/5 * * * *',
    'SELECT qkit.request_payment_check()'
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'the payment check was not scheduled: %', SQLERRM;
END
$do$;
