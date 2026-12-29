# schema

## Purpose

Admin page `/admin/schema`: shows, for the environment it runs in, which repo migrations look unapplied and which qkit functions `anon`/`authenticated` can execute that they should not (or cannot but should), and whether the `qkit-` scheduled jobs are running. Migrations are applied by hand in the SQL editor, so staging and prod drift and there is no reliable ledger.

## Contents

- `page.tsx`, `AdminSchemaPage` async server component (`revalidate = 0`). Gated by `requireAdmin()` (404 for non-admins). Calls `qkit.admin_schema_probe()` (migration 0145, service-role only) through `createServiceClient()` and renders the environment label from `VERCEL_ENV`.
- `schema-report.tsx`, `SchemaReportView`: summary line, scheduled jobs, missing migrations (newest first), grant findings, the not-verifiable list (long file, function and marker names wrap inside their row), and the "Schema probe not installed" state shown until 0145 is applied.
- `job-health.tsx`, `JobHealthList`: one row per expected job with a text state badge, its schedule and last run and success in Singapore time. Without migration 0157 (or with an unreadable job history) it says job health is not available.
- `page.dom.test.tsx`: 404 for non-admin, rendered report, not-installed state, healthy, failed and unavailable job health.

## Library files (`src/lib/admin/`)

- `schema-expectations.ts`: `MIGRATION_EXPECTATIONS`, one entry per migration from 0100 on (plus 0097, for its job) with markers (table, column, function, enum value, index, constraint, trigger, cron job, their absence, or `unverifiable` with a reason), plus the `PUBLIC_RPCS` and `AUTHENTICATED_ONLY_RPCS` grant allowlists. `schema-check.test.ts` fails when a new migration has no entry, so add one with every migration.
- `schema-check.ts`: Zod schema for the probe JSON and the pure comparison (`checkMigrations`, `checkGrants`, `buildSchemaReport`).
- `schema-cron-health.ts`: the pure job states. A job counts as stopped after three intervals (every-N-minutes schedules) or 26 hours (daily); other schedule text reads "Unknown". The payment check is judged by its heartbeat (15 minutes, as in 0155), not by its cron run.
- `schema-probe.ts`: `runSchemaProbe` folds RPC errors into `ok | not_installed | error`; `environmentLabel`.

## Limits

- Migrations marked `unverifiable` (function body edits, data backfills, privilege changes) cannot be checked from the catalog; the page shows how many, so "nothing missing" does not mean "all applied".
- Run history older than 7 days is purged (0157), except each job's newest run and newest successful run, so a job that stopped long ago still reads "No recent success" or "Last run failed".
- A migration whose only markers are `noTable`/`noColumn` (0116, 0137, 0141) shows as present on a database that never had the table.
- Trigger functions are skipped by the grant check, since Postgres grants EXECUTE to PUBLIC by default.

## Connectivity

Reads `qkit.admin_schema_probe()`, created by `supabase/migrations/0145_admin_schema_probe.sql` and redefined by `0157_cron_health.sql`; its type is `admin_schema_probe` in `src/lib/db-types/functions.ts`. Linked from the Schema tab of the staff frame (`src/lib/admin-manifest.ts`).

The page uses the shared staff width (`ADMIN_MAIN` from `@merqo/ui`).

## Parent

[admin](../README.md)
