-- Nothing noticed a scheduled job that stopped or failed, and
-- cron.job_run_details grew without limit. This redefines the 0145 probe with
-- one added field, cron_health, for /admin/schema, and purges qkit's own run
-- history daily.
--
-- Order: safe either way. This file without the code adds a field the older
-- page strips when it parses the probe. The code without this file sees no
-- cron_health and says job health is not available yet.
-- Apply by hand in the SQL editor; it needs 0145 and is safe to re-run.
-- Running 0145 again afterwards drops cron_health.
--
-- The purge keeps each job's newest run and newest successful run whatever
-- their age, so a job that stopped long ago does not read as never having run.
-- It only reaches qkit- jobs, so another kit's history in the shared
-- cron tables is left alone. The history of a job that was unscheduled has no
-- job row to name it and stays.
--
-- Rollback:
--   SELECT cron.unschedule('qkit-cron-history-purge');
--   DROP FUNCTION qkit.purge_cron_run_history();
--   re-run 0145_admin_schema_probe.sql (restores the function and its grants).

CREATE OR REPLACE FUNCTION qkit.admin_schema_probe()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
  cron_jobs jsonb;
  cron_health jsonb;
  heartbeat_at timestamptz;
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(jsonb_agg(jobname ORDER BY jobname), ''[]''::jsonb) FROM cron.job WHERE jobname IS NOT NULL'
      INTO cron_jobs;
  END IF;

  -- Each read has its own handler so that a permission problem costs only that
  -- value, never the rest of the probe.
  BEGIN
    IF to_regclass('qkit.job_heartbeats') IS NOT NULL THEN
      EXECUTE 'SELECT last_ok_at FROM qkit.job_heartbeats WHERE job = ''payment-check'''
        INTO heartbeat_at;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    heartbeat_at := NULL;
  END;

  -- return_message and command are left out: both can quote data.
  BEGIN
    IF to_regclass('cron.job') IS NOT NULL
       AND to_regclass('cron.job_run_details') IS NOT NULL THEN
      EXECUTE $q$
        SELECT coalesce(jsonb_agg(jsonb_build_object(
          'name', j.jobname,
          'schedule', j.schedule,
          'active', j.active,
          'last_run_status', last_run.status,
          'last_run_at', last_run.start_time,
          'last_success_at', last_ok.at,
          'heartbeat_at',
            CASE WHEN j.jobname = 'qkit-payment-check' THEN $1 END
        ) ORDER BY j.jobname), '[]'::jsonb)
        FROM cron.job j
        LEFT JOIN LATERAL (
          SELECT d.status, d.start_time
          FROM cron.job_run_details d
          WHERE d.jobid = j.jobid
          ORDER BY d.runid DESC
          LIMIT 1
        ) last_run ON true
        LEFT JOIN LATERAL (
          SELECT coalesce(d.end_time, d.start_time) AS at
          FROM cron.job_run_details d
          WHERE d.jobid = j.jobid AND d.status = 'succeeded'
          ORDER BY d.runid DESC
          LIMIT 1
        ) last_ok ON true
        WHERE starts_with(j.jobname, 'qkit-')
      $q$
        INTO cron_health
        USING heartbeat_at;
    END IF;
  -- OTHERS leaves out query_canceled, which is how a statement timeout on the
  -- history table (shared with the other kits, no index on jobid) arrives.
  EXCEPTION WHEN query_canceled OR OTHERS THEN
    cron_health := NULL;
  END;

  SELECT jsonb_build_object(
    'tables', (
      SELECT coalesce(jsonb_object_agg(t.table_name, t.cols), '{}'::jsonb)
      FROM (
        SELECT c.table_name, jsonb_agg(c.column_name ORDER BY c.ordinal_position) AS cols
        FROM information_schema.columns c
        JOIN information_schema.tables tb
          ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
        WHERE c.table_schema = 'qkit' AND tb.table_type = 'BASE TABLE'
        GROUP BY c.table_name
      ) t
    ),
    'functions', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'name', p.proname,
        'is_trigger', p.prorettype = 'pg_catalog.trigger'::regtype,
        'args', pg_get_function_identity_arguments(p.oid),
        'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
        'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE')
      ) ORDER BY p.proname, p.oid), '[]'::jsonb)
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'qkit'
    ),
    'enums', (
      SELECT coalesce(jsonb_object_agg(e.typname, e.vals), '{}'::jsonb)
      FROM (
        SELECT ty.typname, jsonb_agg(en.enumlabel ORDER BY en.enumsortorder) AS vals
        FROM pg_catalog.pg_type ty
        JOIN pg_catalog.pg_namespace n ON n.oid = ty.typnamespace
        JOIN pg_catalog.pg_enum en ON en.enumtypid = ty.oid
        WHERE n.nspname = 'qkit'
        GROUP BY ty.typname
      ) e
    ),
    'indexes', (
      SELECT coalesce(jsonb_agg(i.indexname ORDER BY i.indexname), '[]'::jsonb)
      FROM pg_catalog.pg_indexes i
      WHERE i.schemaname = 'qkit'
    ),
    'constraints', (
      SELECT coalesce(jsonb_agg(co.conname ORDER BY co.conname), '[]'::jsonb)
      FROM pg_catalog.pg_constraint co
      JOIN pg_catalog.pg_namespace n ON n.oid = co.connamespace
      WHERE n.nspname = 'qkit'
    ),
    'triggers', (
      SELECT coalesce(jsonb_agg(tg.tgname ORDER BY tg.tgname), '[]'::jsonb)
      FROM pg_catalog.pg_trigger tg
      JOIN pg_catalog.pg_class cl ON cl.oid = tg.tgrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
      WHERE n.nspname = 'qkit' AND NOT tg.tgisinternal
    ),
    'cron_jobs', cron_jobs,
    'cron_health', cron_health
  ) INTO result;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION qkit.admin_schema_probe() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION qkit.admin_schema_probe() TO service_role;

-- Drops qkit run history older than seven days, except each job's newest run
-- and newest successful run. Returns how many rows it removed.
CREATE OR REPLACE FUNCTION qkit.purge_cron_run_history()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  removed integer := 0;
BEGIN
  IF to_regclass('cron.job') IS NULL
     OR to_regclass('cron.job_run_details') IS NULL THEN
    RETURN removed;
  END IF;

  -- "Newest" is by runid, as in the probe. IS DISTINCT FROM because a job that
  -- never succeeded has no success to keep.
  WITH kept AS (
    SELECT r.jobid,
           max(r.runid) AS last_run,
           max(r.runid) FILTER (WHERE r.status = 'succeeded') AS last_success
    FROM cron.job_run_details r
    JOIN cron.job j ON j.jobid = r.jobid
    WHERE starts_with(j.jobname, 'qkit-')
    GROUP BY r.jobid
  )
  DELETE FROM cron.job_run_details d
  USING kept k
  WHERE d.jobid = k.jobid
    AND d.runid IS DISTINCT FROM k.last_run
    AND d.runid IS DISTINCT FROM k.last_success
    AND coalesce(d.end_time, d.start_time) < now() - interval '7 days';
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END;
$$;

-- Only the owner, which pg_cron runs the job as, may execute it.
REVOKE EXECUTE ON FUNCTION qkit.purge_cron_run_history()
  FROM PUBLIC, anon, authenticated, service_role;

-- Daily, through pg_cron. Best-effort as in 0155: where pg_cron is unavailable
-- or the role may not enable it, the migration still succeeds.
-- cron.schedule with a job name replaces a job of that name.
DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron'
  ) THEN
    RAISE NOTICE 'pg_cron is not available: the run history purge is not scheduled';
    RETURN;
  END IF;
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.schedule(
    'qkit-cron-history-purge',
    '37 3 * * *',
    'SELECT qkit.purge_cron_run_history()'
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'the run history purge was not scheduled: %', SQLERRM;
END
$do$;
