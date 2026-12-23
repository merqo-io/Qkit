# vendor-activity

## Purpose

Endpoint reporting one vendor's richer cross-kit activity snapshot to
merqo's admin `/admin/vendors/[email]` detail page — plan, health triage
status, a few labeled metrics, and last-activity timestamp — looked up by
email. Generalizes `../vendor-status`'s `{active, plan}` shape into the
shared `{active, plan, status, metrics, lastActivityAt}` plus an additive `firstOrderAt` (earliest non-cancelled order across the vendor's booths, or null) contract every
kit implements; see
`docs/business/2026-08-26-cross-kit-vendor-activity-design.md` (outside
this repo) for the cross-kit design.

## Contents

- `route.ts` — `GET(request)`. Guarded by `bearerOk()` (shared-secret
  `Authorization: Bearer` check against `MERQO_METRICS_SECRET`, imported
  from `@/lib/merqo/auth`). Reads `email` off the query string, validated
  with `z.object({ email: z.email() })`. Resolves the email to an
  auth user and `vendors` row via `findVendorByEmail()`
  (`@/lib/merqo/find-vendor`) — 404 if no auth user matches. Reads the matching
  `vendors` row — 404 if none exists (a vendor who has never touched QKit
  at all). For a vendor that does exist, reads that vendor's `booths`,
  the vendor's `vendor_entitlements` row (plan reports `pro` for any paid tier, a running Event Pass drives the `expiring` status), and open `merqo.support_messages` (service-client cast to the
  `merqo` schema, same pattern as `admin/page.tsx`/`admin/vendors/[id]/
page.tsx` — merqo's own RLS on that table gates on `merqo_team` membership,
  not QKit admin membership; the authenticated machine endpoint uses its service role to bypass that RLS), then that vendor's `orders` (scoped to
  those booth ids), and delegates the actual aggregation to
  `computeVendorActivity` (`@/lib/merqo/vendor-activity`). In parallel it
  reads the last 72 hours of `ops_events` through `summarizeIncidents`
  (`@/lib/ops-events`) and adds `incidents` (per kind: count, `lastAt`) and
  `recent` (newest 10: kind, ref, code, at) per `vendorActivityPayloadSchema`
  in `@merqo/ui/contracts`. If that read fails (for example before migration
  `0108` is applied) both fields are omitted and the rest still returns 200.
- `route.test.ts` — tests the 401/400/404/200/503 status branches against a
  mocked Supabase client, that an open support message surfaces as
  `status: "attention"`, that `incidents`/`recent` parse with the contract
  schema, and that a failed `ops_events` read omits them.

## Connectivity

Shares `bearerOk()` (`@/lib/merqo/auth`) with the other metrics routes in `../`,
and `findVendorByEmail()` (`@/lib/merqo/find-vendor`) with `../vendor-metrics/`. Delegates status
classification to `@/lib/admin/vendor-health`'s `buildVendorHealth` (via
`computeVendorActivity`) — the same triage the `/admin` vendor console
renders, so this endpoint's `status` never drifts from what a QKit admin
sees locally. `computeVendorActivity` takes the pass expiry as input to that same triage.

## Parent

[merqo](../README.md)

The route reads vendor data through `readActivityData`.
