# PrintKit

## Purpose

Server-only HTTP client for PrintKit's `/api/v1/print-jobs` (job creation),
`/api/v1/print-jobs/requeue` (requeue an order's failed labels),
`/api/v1/print-locations` (location registration) and
`/api/v1/print-locations/status` (is this booth's printer reachable) APIs — a separate
sibling kit that bridges an order to a vendor's physical kitchen/receipt
printer. Print-job status changes still flow the other direction (PrintKit calls
QKit's own `/api/printkit/print-status` route, not covered by this module).

## Contents

- `client.ts` — `createPrintJob({vendorId, orderId, boothId, customerName,
orderNumber})`: fires a job-creation request and returns a
  `PrintkitResult<{id}>` (`{ok:true,data}` | `{ok:false,status,error,code?}`),
  never throwing. `registerPrintLocation({vendorId, sourceRef, label,
  active})`: registers/updates a booth as a printkit "print location" —
  `active` mirrors the booth's own `print_enabled`, and PrintKit uses a
  vendor's active-location count to decide auto-delivery (exactly one active
  location auto-delivers; 2+ stays queued for manual assignment), so a booth
  that's deleted or has printing turned off must be re-registered with
  `active: false`, never just left alone. Both functions read
  `PRINTKIT_KIT_SECRET` and `NEXT_PUBLIC_PRINTKIT_URL` at request time (not
  import time). Unlike `../paykit/client.ts`, an unset
  `NEXT_PUBLIC_PRINTKIT_URL` has **no fallback host** — it degrades to the
  same "not configured yet" result as a missing secret rather than guessing a
  `*.vercel.app` subdomain, because guessing could send the bearer secret to an unclaimed or incorrect host.
  Bearer-authenticates as `Authorization: Bearer qkit:<secret>`, validating
  the response body against a local Zod schema.
  `requeuePrintJob(vendorId, orderId, boothId)`: asks PrintKit to requeue the
  order's failed labels. `attempt_at` stays a string so its microseconds
  survive.
  `getPrintJobStatuses(vendorId, sourceRefs)`: what PrintKit holds for up to
  20 orders (`queued`, `printed`, `failed` or `unknown`), 10 s timeout. A
  PrintKit without the route answers 404.
- `apply-status.ts` — `printStatusUpdate`: the conditional `orders` update
  shared by the callback route and the repair, so an older attempt cannot
  overwrite a newer one.
- `reconcile.ts` — `reconcileQueuedPrints`: repairs a lost callback. It reads
  the vendor's own open orders from the last 24 hours that have been `queued`
  for over two minutes (oldest first, 20 at most), asks PrintKit once, and
  writes `printed`/`failed`; `unknown` becomes `failed` so the reprint button
  appears. A row is written only if it is still `queued` with the timestamp that
  was read. Any error changes nothing. Tested through
  `src/app/dashboard/print-reconcile-actions.test.ts`.
- `client.test.ts` — tests, for `createPrintJob` and `registerPrintLocation`, the missing-secret degrade
  path, the missing-URL fail-closed path (both never call `fetch`), the
  bearer header/payload shape, non-2xx error-body surfacing, network-failure
  handling, and an invalid-JSON response body (both collapse to `ok:false`
  without throwing). These mocked failures do not establish current deployment availability.

`getPrinterStatus(boothId)` is the newest of the three: PrintKit owns
whether a booth's printer is set up and reachable, for every kind of printer
it supports, so QKit asks over HTTP instead of subscribing to PrintKit's own
realtime channel with QKit's Supabase client. That subscription used to work
only because the two kits share a Supabase project, and only for a Bluetooth
bridge; a cloud printer has no bridge to publish presence at all.
Its answer also carries `manage_url`, the PrintKit page for this booth's
printer. The client keeps it only when it is an http(s) URL and reads
anything else, including no field at all, as null: the link is optional and
a bad one must never cost the vendor the status. `client.test.ts` covers
each of those cases. It also carries `registered`, false when PrintKit has no
active record of the booth; a missing or non-boolean value reads as undefined
and never fails the status. `printkitConfigured()` says whether QKit holds both the
PrintKit address and its secret, so a caller can tell "not set up in this
deployment" from "PrintKit did not answer".

## Connectivity

`reconcileQueuedPrints` is called from
`src/app/dashboard/print-reconcile-actions.ts`, on the open board's poll.

`createPrintJob` is called from `src/app/o/[code]/notify.ts`
(`notifyPrintkit`, fired best-effort from paid walk-ups, vendor Start,
confirmed payments and the board's print action, gated on the booth's `print_enabled` — looks up the order's real `id`
itself, since `place_order`'s RPC output carries none, and marks
`orders.print_status = 'queued'` on a successful job creation, or `'failed'` when the job could not be created:
unset env, a 403 from a plan without labels, or any other non-2xx). The job
payload carries an optional `queue_position`: open orders (not cancelled or
completed) at the same booth created before this one, plus one, snapshotted at
job creation and omitted when the count fails. The request shape is pinned by
`print-job-contract.test.ts` against `src/test/fixtures/qkit-print-job.json`,
a fixture mirrored byte for byte from printkit (printkit validates
`queue_position` as an integer from 1 to 9999); change it in both repos together.
`requeuePrintJob` is called only for the board's print action on a failed
label (`notifyPrintkit` with `requeue: true`); automatic callers never requeue.
A 200 writes `queued` or `printed` with `print_status_updated_at = attempt_at`,
only over the failure that was read, so a newer callback wins. A 404, including
the HTML one from a PrintKit without the route, falls back to job creation.
`registerPrintLocation` is called from `src/app/dashboard/booths/actions.ts`
(`syncPrintLocation`, best-effort from both `saveBooth`, matching
`print_enabled`, and `deleteBooth`, always `active: false`; it retries once on
no answer or a 5xx), and from `/api/printkit/printer-status`, which registers a
print-enabled booth PrintKit reports as not `registered`.
`PRINTKIT_KIT_SECRET` / `NEXT_PUBLIC_PRINTKIT_URL` are the two env vars this
module reads. No browser code reads `NEXT_PUBLIC_PRINTKIT_URL`: the Printing section's
link comes from PrintKit's `manage_url`, not from a path built here.
`registerPrintLocation`'s returned id is not stored; PrintKit keys a
location on the booth id.

## Parent

[lib](../README.md)

`labels.ts` validates the persisted order snapshot and expands one label per item unit, bounded at 100 total. Modifier text over 240 characters is rejected so the caller records a print failure rather than silently discarding preparation details. `createPrintJob` can send the new `label_batch` contract; old calls without labels retain the legacy single-label body. See the multi-drink specification for the item-classification default, PrintKit migration dependency and physical acceptance steps.
