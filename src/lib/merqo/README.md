# merqo

## Purpose

QKit's dealings with merqo, the hub: bearer auth for the merqo-to-kit routes,
fleet metrics, entitlement contract, vendor status, activity and profile, support
messages, and the kit-to-merqo notify calls.

## Contents

- `auth.ts` — `bearerOk`/`provisionBearerOk`: constant-time bearer-token
  checks against `MERQO_METRICS_SECRET`/`MERQO_PROVISION_SECRET` respectively
  — deliberately separate secrets, since leaking the routine metrics-polling
  one must not also grant the tenant-provisioning write. `listAllAuthUsers`
  reads every auth page and fails the lookup on any page error;
  `findAuthUserByEmail` resolves shared-auth accounts for cross-kit admin flows.
- `vendor-telegram.ts`: `getTelegramLinkStatus(vendorId)` (`linked` / `unlinked` / `unknown` on any failure), `mintTelegramDeepLink(vendorId)` (null on failure), `sendTelegramTest(vendorId)` (a fixed message through `POST /api/merqo/notify-vendor`: `sent`, `not_linked` or `failed`) and `unlinkTelegram(vendorId)`, which deletes the `merqo.vendor_telegram` row every kit shares with the service client. Tests in `vendor-telegram.test.ts`.
- `customer-notify.test.ts` — tests (incl. `getCustomerConnectStatus` true/false/non-2xx/timeout/bad body and the `button` pass-through) the request body/header shape for
  all three calls and the fail-closed/never-throw behavior on non-2xx,
  timeout, and network-error cases, plus `notifyCustomer`'s parsed
  `{ sent, delivered }` result (`delivered` null when merqo omits it).
- `customer-notify.ts` — `merqoAuthHeaders()` (the kit bearer header, empty when
  the secret is unset, also used by the plan page catalog fetch); `merqoFetch(path, body)` (the bearer POST, also used by `vendor-telegram.ts`); `mintCustomerConnectToken(vendorId, kitSlug,
notifyRef)`/`notifyCustomer(vendorId, notifyRef, message, button?)` (optional Telegram inline `{text, url}` button)/`getCustomerConnectStatus(vendorId, notifyRef)` (`POST /api/merqo/customer-connect-status`, `boolean | null`, null on any failure)/
  `notifyVendor(vendorId, message)`: server-only HTTP client for merqo's
  `POST /api/merqo/customer-connect-token`/`POST /api/merqo/notify-customer`/
  `POST /api/merqo/notify-vendor` endpoints (bearer `MERQO_CUSTOMER_SECRET`,
  `AbortSignal.timeout(3000)`) — the first **kit → merqo** HTTP direction in
  this codebase (every other cross-kit call flows merqo → kit).
  `notifyVendor` is the Phase A2 replacement for QKit's own now-retired
  Telegram bot (`placeOrder`'s vendor order-alert call — see
  `docs/superpowers/specs/2026-08-16-vendor-telegram-connect-design.md`).
  All three fail closed: `mintCustomerConnectToken` Zod-validates the response
  and returns `null` on any non-2xx/timeout/network error or unexpected body,
  `notifyCustomer`/`notifyVendor` catch + log and never throw
  (`notifyVendor` answers `sent`, `not_connected` for merqo's `sent: false`, or
  `failed`), same
  fail-closed philosophy as `fetchEarnConfig` in `earn-link.tsx`. All three
  share one `merqoFetch` helper for the bearer-auth/timeout mechanics.
- `entitlement-contract.ts`, `entitlementPayloadSchema`, the verbatim wire contract for merqo's entitlement push (kit, tier, founder, stats window, Event Pass window, expiry, `issued_at`).
- `metrics.test.ts` — tests the metrics aggregation against synthetic
  vendor/booth/order fixtures.
- `metrics.ts` — `computeMerqoMetrics`: QKit's own business metrics
  (revenue/GMV, active vendors, weekly order deltas, signups, plan mix,
  activation funnel) built on top of
  `admin-stats.ts`'s `summarizeVendors`/`activationFunnel`.
- `support.ts` — `submitSupportMessage`: cross-schema RPC wrapper
  calling merqo's `submit_support_message` (`supabase.schema("merqo").rpc(...)`)
  so a vendor's Get-help message lands in the shared cross-kit
  `merqo.support_messages` inbox — QKit's own local `support_messages`
  table was dropped (migration `0073`) once every reader/writer converged.
  Also exports `MerqoSupportMessagesSchema`, the hand-written mirror of that
  table's row shape shared by every admin page/route that reads it (each
  narrows via its own `.select(...)` string rather than redeclaring the type).
- `find-vendor.ts`: `findVendorByEmail`, the email-to-`vendors`-row lookup shared
  by the `vendor-activity` and `vendor-metrics` routes (found, not found or
  read unavailable).
- `overview.ts`: `readOverview`/`buildOverview`, the sales and setup figures
  behind the `overview` object of `GET /api/merqo/vendor-metrics`; tested through
  that route.
- `vendor-metrics.ts` (+ test): `computeVendorMetrics` and `metricsWindow`, the
  plan-aware order and sales figures behind `GET /api/merqo/vendor-metrics`.
- `vendor-activity.test.ts` — tests the 30d order/revenue rollup, the
  zeroed-fresh-vendor case, and that an open message/expiring pass surface
  the same `attention`/`expiring` statuses the admin console shows.
- `vendor-activity.ts` — `computeVendorActivity(vendor, { booths, orders,
passExpiresAt, hasOpenMessage }, nowMs)`: pure aggregation behind `GET
/api/merqo/vendor-activity` — orders/revenue (30d) and booth counts (orders with `is_test` are dropped first, so a test order never starts the Pro trial), plus a
  `status` delegated to `admin-vendor-health.ts`'s `buildVendorHealth` so it
  matches the admin console's own triage rather than re-deriving it, and a
  `firstOrderAt` (earliest non-cancelled order across the vendor's booths, or
  null) that merqo uses to start the free Pro trial.
- `vendor-profile.test.ts` — tests the RPC call shape (schema/function
  name, args) and that a Postgres error surfaces as a thrown `Error` with the
  underlying message.
- `vendor-profile.ts` — `getOrCreateVendorProfile`/`patchVendorProfile`:
  cross-schema helper calling merqo's `get_or_create_vendor_profile`/
  `patch_vendor_profile` RPCs (`supabase.schema("merqo").rpc(...)`) so
  business name + social links read/write against the shared
  `merqo.vendor_profile` table instead of the stale `qkit.vendors` columns.
- `vendor-status.test.ts` — tests the email-to-vendor resolution,
  including no-match cases.
- `vendor-status.ts`, `resolveVendorStatus(email, authUsers, vendors, tierOf)`:
  two-step email → auth user → vendor lookup, reporting the effective tier from `tierOf` (vendors has no email
  column) for admin vendor search.

## Parent

[lib](../README.md)
