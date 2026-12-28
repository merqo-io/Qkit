# admin

## Purpose

Admin-only logic: the access gate, fleet stats, vendor health and vendor
names.

## Contents

- `access.test.ts` — tests the admin gate's 404-on-unauthorized behavior.
- `access.ts` — `isAdmin(userId)` (row-presence check against the `admins`
  table) and `requireAdmin()`, the `/admin` route/action gate that 404s (not
  403s, to avoid revealing the route) signed-out or non-admin users.
- `stats.test.ts` — unit tests for the above four aggregation functions.
- `stats.ts` — `activationFunnel` (signed-up → booth → order → Pro,
  distinct-vendor counts), `latestActivePassByVendor` (per-vendor live-license
  expiry map), `summarizeVendors`/`summarizeEvents` (plan/signup and event-type
  rollups) for the `/admin` overview.
- `vendor-health.test.ts` — tests status classification rules and the
  health-map rollup.
- `vendor-health.ts` — `vendorStatus`/`buildVendorHealth({ vendors, booths, orders, openMessageVendorIds }, nowMs)`: classifies each
  vendor into a banded `VendorStatus` (`attention`/`expiring`/`stuck`/`quiet`/
  `new`/`healthy`, first-match-wins) plus `statusRank` (triage sort key) and
  `passHoursLeft`; deliberately not a synthetic numeric score.
- `vendor-names.test.ts` — tests parallel resolution, dedup of repeated
  ids into a single call each, and the empty-list no-op.
- `vendor-names.ts` — `vendorStallNames(supabase, vendorIds)`: resolves
  each vendor id's business name from `merqo.vendor_profile` (via
  `getOrCreateVendorProfile`), one RPC per unique id run in parallel —
  admin-only, low-traffic call sites, no batch-read RPC exists on the merqo
  side.
- `order-inspector.ts` and `.test.ts` — pure helpers for `/admin/orders`: Zod `parseOrderSearch`, `buildOrderSearchPlan` (uuid = order id, digits = order number, Singapore-day date range, page range), timeline/print/items/alerts shapers, and PII masking (`maskCustomerName`, `maskEndpoint`). Print stuck rule reuses `PRINT_STUCK_MS`.
- `order-inspector-queries.ts` — service-client loaders `searchOrders`, `loadOrderDetail` (also resolves the customer-facing daily-reset number via `resolveOrderDisplay`), `loadOpsEvents`; callers must pass `requireAdmin` first.
- `ops-events-feed.ts` and `.test.ts` — `parseOpsEventsFilter` (kind, vendor, 24h/7d/30d window), `windowStart`, `shapeOpsEvents` (vendor name, order link for uuid refs).
- `booth-checks.ts` and `booth-inspector.ts` — booth inspector checks and loader for the admin booth pages (added by the booth inspector slice, PR #614).
- `schema-check.ts`, `schema-probe.ts` and `schema-expectations.ts` — the admin schema check: expected schema, the probe that reads the live one, and the comparison (added by the schema check slice, PR #613). The `0155` entry also expects the `qkit-payment-check` cron job. `PUBLIC_RPCS` lists what `anon` may execute; the server-only ordering functions (`0154`) are not on it, so Grants lists them until that migration is applied.
- `schema-cron-health.ts` and `.test.ts` — turns the probe's `cron_health` (migration `0157`) into one state per expected `qkit-` job. Add a new job to `EXPECTED_CRON_JOBS` along with its `cronJob` marker; a test compares the two.

Aggregations take a `paid` flag derived from the cached tier (any tier above free) instead of the retired `vendors.plan` column.

## Parent

[lib](../README.md)

`access.ts`: `requireAdmin()` also requires a verified second factor (`aal2`) and redirects to `/mfa`; `requireAdminMember()` is the membership-only check the MFA page uses.

`booth-inspector.ts` formats the booth "Last order" value with `formatStamp` from `order-inspector.ts` (Singapore time, SGT label).

`schema-expectations.ts` lists `booths.arrival_confirm_method` for migration 0159.
