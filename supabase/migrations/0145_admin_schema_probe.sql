-- Read-only description of the qkit schema for the /admin/schema page.
-- Migrations are applied by hand in the SQL editor, so staging and prod drift
-- and supabase_migrations is not a reliable ledger. The page compares this
-- snapshot with the markers committed in src/lib/admin/schema-expectations.ts.
--
-- Only SELECTs from pg_catalog, information_schema and (when present) cron.
-- Service-role only: it reveals function grants, so no anon/authenticated EXECUTE.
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
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(jsonb_agg(jobname ORDER BY jobname), ''[]''::jsonb) FROM cron.job WHERE jobname IS NOT NULL'
      INTO cron_jobs;
  END IF;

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
    'cron_jobs', cron_jobs
  ) INTO result;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION qkit.admin_schema_probe() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION qkit.admin_schema_probe() TO service_role;
