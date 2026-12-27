# Arrival Confirmation — QR-scan Method (design)

**Date:** 2026-09-18
**Status:** Implemented (migration `0159_arrival_confirm_method.sql`)
**Extends:** `docs/superpowers/specs/2026-07-21-arrival-confirmation-design.md`
("Decided", shipped in migration `0064_booth_arrival_confirmation.sql`).
That spec's Decisions 1-4, 7 and the schema/`confirmArrival`/`ADVANCE`
architecture are unchanged and not repeated here — only the parts this
extends are covered below.
**Source:** Manfred's original F1 backlog item
(`docs/meta/2026-07-17-manfred-feature-backlog.md`) plus an in-chat
brainstorm (2026-09-18) once the second-AAR backlog closed out and F1 came
back into scope.

## Problem

The 2026-07-21 spec shipped exactly one confirmation mechanism: the
customer taps "I'm here, start my order" on their own status page. That
tap is a single, unconfirmed button press with no cost to a false
positive other than software state — but the real-world cost isn't
software. For a melt-sensitive item (ice cream, the concrete case this
whole feature exists for), a vendor who sees the order flip to
`preparing` scoops immediately; if the tap was a pocket-press or an
early tap from across the venue, the product is wasted before anyone
notices, regardless of whether the _status_ gets reverted afterward.

Two changes address this:

1. A second confirmation method — the customer scans a QR code posted at
   the booth counter, which requires physical presence at that specific
   location in a way a phone tap doesn't.
2. A lightweight confirm step added to the tap path itself, since it
   stays available (below) and currently has zero friction.

## Relationship to the original spec's rejected idea

The 2026-07-21 spec rules out "vendor-side QR rescan as an alternative confirm
path". That is about staff operating a scanner. Here the customer scans a static
poster at the booth, closer to the self-checkout pickup kiosk
(`docs/superpowers/specs/2026-09-13-payment-first-checkout-and-self-checkout-pickup-design.md`).

## Decisions

1. **Per-booth method.** `requires_arrival_confirm` stays the on/off switch.
   `arrival_confirm_method` (`tap` or `qr_scan`) only matters while it is on.
2. **The default is `tap`.** Existing booths have no arrival poster, so any
   other default would block their customers. `qr_scan` is preselected only
   when a vendor switches "Hold prep until arrival" on by hand on a booth that
   did not have it. A hold switched on automatically (a new pay-at-counter
   booth) or by onboarding is `tap`, and stays `tap` if the vendor switches it
   off and on again. Choosing `qr_scan` shows a note that the poster has to be
   printed. It links to the booth's QR page only once the booth is saved with
   `qr_scan`, so following it cannot lose the choice.
3. **One method shown at a time.** Offering both would let a customer take the
   tap path whatever the vendor chose.
4. **The tap asks first.** The button opens a confirm dialog ("Are you at the
   counter?"). Its words hold for print booths too, where arrival moves the
   order to `confirmed` and staff start it later.
5. **The scan needs no second dialog.** Scanning at the counter and then
   tapping on the page it opens are already two deliberate actions.
6. **No new customer action.** `confirmArrival` is method-agnostic; the arrive
   page is another caller of it, with the same rules and rate limit.
7. **No typed order number.** Public order actions require the per-order access
   token to stop enumeration.
8. **Staff fallback: "Customer is here".** A "Not here yet" ticket on a
   `qr_scan` booth has this item in its menu, hidden while the payment is
   unverified. It makes the same move as `confirmArrival` and stamps
   `arrived_at`. No Start button returns to the ticket, and tap booths are
   unchanged. No label is printed by the check-in: a print booth's order stops
   at `confirmed` and Start prints it.
9. **Poster.** `react-qr-code`, already used by the ordering poster.

## Data model

```sql
ALTER TABLE qkit.booths
  ADD COLUMN arrival_confirm_method text NOT NULL DEFAULT 'tap'
    CHECK (arrival_confirm_method IN ('tap', 'qr_scan'));
```

With column-level `INSERT`/`UPDATE` grants to `authenticated`. The migration is
applied by hand after the code is deployed, so every reader takes the column in
its own query (`src/lib/arrival-method.ts`) and treats a missing one as `tap`,
and a booth save writes the other fields and says the counter scan was not
saved.

Only the missing column means `tap`. After any other failed read the method is
unknown: the status page shows no button and says to scan the code at the
counter if there is one, to reload, or to ask the staff; the arrive page
promises no staff check-in; the board still loads without "Customer is here";
and no arrival poster is offered.

## Customer flow

- **Tap:** the status page button, then the confirm dialog.
- **Scan:** the status page says to scan the code at the counter and that staff
  can check them in from their order number. The poster opens
  `/order/[boothId]/arrive`, public like `/order/[boothId]/pickup`, with no
  order or token in the URL.
- The arrive page reads the orders this phone saved for the booth, asks each
  one's status, and shows every recent one by its own state in a single view:
  a check-in just made, then waiting (with its button), payment needed, ready
  to collect, started, and "could not check" with a retry. Empty sections are
  left out. Nothing is confirmed on load.
- Recent means placed within `STALE_ORDER_VIEW_HOURS`. An older order is never
  offered, so one left from another day cannot be started by mistake, and an
  older entry that cannot be read asks for no retry.
- With nothing to show, a `qr_scan` booth says to tell the staff the order
  number; a `tap` booth says to open the order page and tap "I'm here", or to
  ask the staff if the only waiting orders are old ones. A booth that does not
  hold prep says no check-in is needed.
- A staff check-in is promised only where the method is known to be `qr_scan`.
  Otherwise the customer is told to ask the staff for help with the order
  number.

## Vendor flow

The booth form shows the method picker under the switch. The booth's QR page
offers an "Arrival poster" beside the "Ordering poster" when the booth holds
prep on `qr_scan`. The arrival poster has its own heading and heavy frame on
screen and in print, and its downloaded PNG carries the caption "SCAN WHEN YOU
ARRIVE".

## Non-goals

- Per-item method choice.
- A typed fallback on the arrive page.
- Analytics on which method vendors pick.
