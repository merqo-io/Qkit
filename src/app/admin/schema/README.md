# schema

## Purpose

Admin page `/admin/schema`: shows, for the environment it runs in, which repo migrations look unapplied and which qkit functions `anon`/`authenticated` can execute that they should not (or cannot but should). Migrations are applied by hand in the SQL editor, so staging and prod drift and there is no reliable ledger.

## Contents

- `page.tsx`, `AdminSchemaPage` async server component (`revalidate = 0`). Gated by `requireAdmin()` (404 for non-admins). Calls `qkit.admin_schema_probe()` (migration 0145, service-role only) through `createServiceClient()` and renders the environment label from `VERCEL_ENV`.
- `schema-report.tsx`, `SchemaReportView`: summary line, missing migrations (newest first), grant findings, the not-verifiable list, and the "Schema probe not installed" state shown until 0145 is applied.
- `page.dom.test.tsx`: 404 for non-admin, rendered report, not-installed state.

## Library files (`src/lib/admin/`)

- `schema-expectations.ts`: `MIGRATION_EXPECTATIONS`, one entry per migration from 0100 on with markers (table, column, function, enum value, index, constraint, trigger, cron job, their absence, or `unverifiable` with a reason), plus the `PUBLIC_RPCS` and `AUTHENTICATED_ONLY_RPCS` grant allowlists. `schema-check.test.ts` fails when a new migration has no entry, so add one with every migration.
- `schema-check.ts`: Zod schema for the probe JSON and the pure comparison (`checkMigrations`, `checkGrants`, `buildSchemaReport`).
- `schema-probe.ts`: `runSchemaProbe` folds RPC errors into `ok | not_installed | error`; `environmentLabel`.

## Limits

- Migrations marked `unverifiable` (function body edits, data backfills, privilege changes) cannot be checked from the catalog; the page shows how many, so "nothing missing" does not mean "all applied".
- A migration whose only markers are `noTable`/`noColumn` (0116, 0137, 0141) shows as present on a database that never had the table.
- Trigger functions are skipped by the grant check, since Postgres grants EXECUTE to PUBLIC by default.

## Connectivity

Reads `qkit.admin_schema_probe()` from `supabase/migrations/0145_admin_schema_probe.sql`; its type is `admin_schema_probe` in `src/lib/db-types/functions.ts`. Linked from the overview shortcuts (`admin/(overview)/page.tsx`).

The page uses the shared staff width (`ADMIN_MAIN` from `@merqo/ui`).

## Parent

[admin](../README.md)
