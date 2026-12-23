# PrintKit

## Purpose

Endpoint the sibling PrintKit product calls into: the inbound half of the
QKit↔PrintKit print-job integration (the outbound half — QKit creating a
print job — is `@/lib/printkit/client.ts`, not a route). Machine-to-machine
(no user session).

## Contents

- `print-status/` — `POST` endpoint PrintKit calls with a print job's
  terminal status; see its own README.
- `printer-status/` — `GET` endpoint QKit's own booth page calls to ask
  PrintKit whether a booth has a printer and whether it is reachable. The
  answer also carries `manage_url`, the PrintKit page for that booth's
  printer. It runs
  the other way round from `print-status/`: QKit is the caller here. It
  exists so the `PRINTKIT_KIT_SECRET` stays on the server, and it answers
  `{printer: null, reachable: false, configured}` rather than an error when PrintKit
  cannot be reached, so an outage reads as "can't check right now" instead of
  "no printer". It also registers a print-enabled booth PrintKit does not know.

## Connectivity

The callback route is guarded by `printkitCallbackBearerOk(request)` from
`@/lib/qkit-printkit-auth` — a plain shared-secret bearer check against
`PRINTKIT_CALLBACK_SECRET`, no `kit_slug:` prefix (unlike `PAYKIT_KIT_SECRET`
in `../../../lib/paykit/client.ts`), since this endpoint has exactly one
caller (PrintKit). Writes land on `orders.print_status`/
`print_status_updated_at` via `createServiceClient()`, surfaced on the
dashboard board as `PrintBadge` in `@/components/board/order-card.tsx`.

The printer-status route instead requires the signed-in vendor and an owned
booth before calling PrintKit; it exposes no machine secret to the browser.

## Parent

[api](../README.md)
