# printer-status

## Purpose

`GET /api/printkit/printer-status?booth=<booth id>` — the booth settings page
asking PrintKit whether this booth has a printer and whether it is reachable
right now.

It exists for one reason: `PRINTKIT_KIT_SECRET` is server-only, so the page
cannot call PrintKit itself without shipping that secret to the browser.

## Contents

- `route.ts` — `GET`. Requires a signed-in vendor, validates the booth id as
  a UUID, and reads the booth through the vendor's own session client, so
  QKit's RLS decides whose booth it is: another vendor's booth is a 404, not
  a PrintKit call. Then delegates to `getPrinterStatus`
  (`@/lib/printkit/client`). The answer is the client's own, `manage_url`
  included, plus `reachable: true`.

  If PrintKit answers `registered: false` for a booth with `print_enabled` on,
  the route reads the booth row again, registers from that fresh row
  (`active: true`; not if the booth is gone, unreadable or has printing off)
  and re-reads the status once. A failed
  registration is logged and, like a failed re-read, answers with the first
  status.

  A PrintKit failure answers `200` with `{printer: null, reachable: false,
configured}`, where `configured` is false when qkit has no printkit address
  or secret,
  rather than an error status. The difference matters in the UI: "we can't
  check right now" is not the same message as "this booth has no printer",
  and only one of them should worry a vendor mid-service.

- `route.test.ts` — signed-out, malformed booth id, another vendor's booth,
  the happy path, the unreachable-printkit degrade, and the registration
  self-heal.

## Parent

[PrintKit](../README.md)
