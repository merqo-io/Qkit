# board

Arrival-confirmed orders retain Start now until the vendor starts preparation. Printing happens after that action for non-payment orders; payment labels require confirmed payment.

## Purpose

The vendor's order ticket and what hangs off it: the status badge and the
read-only payment badge with its Review payment link to PayKit. Rendered by the live order board and by the
completed-orders history.

## Contents

- `order-card.dom.test.tsx` — RTL tests for `OrderCard`'s status
  transitions, action-button wiring, the `displayNumber` override, the
  walk-up origin badge, the batch-select checkbox, the read-only payment
  badge (Paid, Payment claimed, Awaiting payment), the Review payment link
  (PayKit's confirm URL with `kit`, `order_ref` and `return_to`; absent once
  paid, not required or cancelled), no Start-now button on a pending order
  with payment outstanding, and the plain Start-now button otherwise.
- `order-card-parts.tsx` — the pieces `OrderCard` is assembled from, moved
  out of `order-card.tsx` unchanged: `TicketMenu` (the "more" menu),
  `TicketItems`, `TicketActions` (the action row and its Undo), the
  `PaymentReview` (payment badge plus Review payment link) and the `PendingUndo` type.
- `order-card.tsx` — `OrderCard`, the vendor's order ticket, laid out for
  reading at a counter: the number (largest, last digit in the accent colour)
  and the customer's name, one line of always-visible options per item (the
  vendor's short codes via `optionCodes` where set, see `@/lib/ticket`), a
  single `AttentionLine` chosen by `ticketAttention` in place of stacked
  badges (including "Label not printed yet" once a print has sat queued over
  2 minutes, ahead of printkit's 30 minute failure timeout), and one next-step button (`TicketActions`). Bump and cancel sit in
  a `TicketMenu` dropdown; a Ready order with no payment expected also shows a
  "Not collected" button under the next step, which confirms in
  `NoShowDialog` and calls `markOrderNoShow` (cancel reason `no_show`); "Preparing" goes unstated. `showDate`
  switches on the history view: date and time, per-line prices and the
  total, none of which the live board shows. The notes below predate this
  layout and describe behaviour that is unchanged (undo, payment review,
  auto-clear, batch select). Signature: `OrderCard({ order, displayNumber,
  overtaken, optionCodes, boothName, agingMin,
overdueMin, onUndoWindowChange, showDate, undoMs, readyAutoClearMs, selectable,
selected, onToggleSelect })`. Item options start expanded, not collapsed behind
  "Show options": whoever writes the order onto a cup needs every
  customisation, and a collapsed card cost one tap per order, over a hundred in
  a service. The toggle remains, for a vendor scanning numbers rather than
  making drinks. The customer name and item names wrap rather than truncate,
  since a cut-off name is what gets written on the cup and called out. A
  walk-up order is tagged "· walk-up" beside the name (no phone to notify, so
  staff call it), except one keyed in without a name: that is saved as
  "Walk-up", and the tag would print the word twice (`showsWalkupTag`). With
  `overtaken` (from `overtakenOrderIds` in `@/lib/orders`, set by the board) the
  card carries a "Passed over" badge: a later order from the same booth is
  already out, so this one was probably finished without anyone marking it. The
  rest: the
  vendor dashboard's live order ticket — status/payment badges (plus a
  "Print failed" badge, `PrintBadge`, when `order.print_status === "failed"`
  — silent for `queued`/`sent`/`printed`/`not_required`, set via PrintKit's
  `POST /api/printkit/print-status` callback — and a
  "Walk-up" badge when `order.source === "walkup"`, staff-entered orders vs.
  the default QR-placed ones — `PaymentBadge`/`PrintBadge`/the inline
  walk-up pill all render through one local `MiniPill({label, className})`,
  since all three shared the identical pill class fingerprint before this
  extraction), an aging
  clock (`orderAgeTone`, ticks every 30s) moved to the footer beside the
  arrival timestamp (`formatTime` from `@merqo/ui`, bare time — or `<Timestamp variant="datetime">`, date+time,
  when `showDate` is set, for the completed-orders history list where every
  card isn't from today), expandable item options, and the advance/cancel
  action buttons wired to the `@/app/dashboard/order-*-actions` files. A
  still-`pending` order with payment outstanding (`payment_status`
  not `confirmed`/`not_required` — keyed on order state via `needsPaymentReview`
  in `@/lib/orders`, not `order.source`) has no Start-now button: the vendor
  taps Review payment, confirms in PayKit, and PayKit's status callback
  starts the order. The card's `pendingUndo` state carries the status to
  revert to and the payment status to preserve.
  Pickup never confirms payment. Completed unpaid orders keep their Review payment link; cancelled orders do not.
  Advancing (Mark Ready/Mark Picked Up) fires instantly — no confirm gate on
  a tapped-dozens-of-times-a-shift button — backed instead by an `undoMs`
  (default `DEFAULT_UNDO_MS`, 4s; vendor-configurable via
  `board_settings.undo_seconds * 1000`) undo window: the button becomes an
  Undo affordance with a left-to-right drain (`.undo-bar` in `globals.css`,
  duration set inline to match `undoMs`), and `onUndoWindowChange(orderId,
  active)` tells the board to keep a just-completed (terminal) order on the
  active grid for that window, since the realtime echo of the very write
  being offered for undo would otherwise filter the card off the board
  first. While `status === "ready"` and `readyAutoClearMs` is set
  (`board_settings.ready_auto_clear_min * 60_000`, vendor-configurable,
  `null` when the vendor hasn't turned auto-clear on), "Mark Picked Up"
  shows the same left-to-right drain (`.autoclear-bar`, reusing `.undo-bar`'s
  `undo-drain` keyframe) for the time left before `sweepReadyOrders` (no bar for booths with self-checkout pickup)
  auto-completes it — set once (in an effect keyed on `ready_at`/`status`/
  `readyAutoClearMs`, not recomputed every poll tick) so it drains smoothly
  from a fixed duration instead of restarting on every re-render; purely
  display, the actual clearing stays server-side. `displayNumber` (optional,
  board_settings.daily_order_number_reset
  — see `displayOrderNumber` in `@/lib/orders`) overrides what's shown/
  referenced everywhere the card names "this order" by number — the
  name/number block itself, and its own cancel confirm dialog — falling back
  to the real `order.order_number` when omitted (every call site except the
  live board itself, e.g. the completed-orders history list, which
  intentionally always shows the real, permanent number). The shown number's
  trailing digit is emphasized in its own `<span>` (`splitTrailingDigit` in
  `@/lib/orders`) so a vendor using a physical pickup-shelf-slot system
  (bubble-tea-chain style — slotting an order by its last digit) can read it
  at a glance. The name/number block sits beside a dedicated bump icon chip
  — an instant tap, no confirm dialog (2026-09-15 — dropped the dialog to
  match `advanceStatus`'s own instant-tap rationale below: a mis-bump has no
  real consequence, just an order prepped slightly out of its natural order),
  disabled once already bumped.
  In multi-booth view, a full-width banner above the header shows the booth
  name next to a `boothColor()` dot. One card treatment at a
  time, prioritized overdue (red wash) > payment-claimed (blue wash) > aging
  (amber wash) > unpaid (blue border on a plain card, open orders only, hidden
  when `showUnpaidBorder` is false; board_settings.show_unpaid_border). The
  says-paid wash is never toggleable and keeps a filled primary attention
  line; its Review payment button uses the deep-amber `status-payment-claimed`
  token. The footer's elapsed
  "Nm" label and the aging tone come from `useNow`, which is `null` until
  mount, so the card SSRs with no label and a "fresh" tone and fills both in on
  the client (no hydration text mismatch). A closed card whose
  `order.auto_completed` is true (the ready-order auto-clear sweep, not a
  vendor's own "Mark Picked Up" tap, completed it) shows a "Restore to
  ready" button calling `restoreAutoCompleted` — this is where the
  completed-orders history list's undo for a premature auto-clear lives —
  alongside a Cancel option (hidden once payment is confirmed, same as the
  live Cancel button) calling the same `cancelOrder`, since the sweep can
  beat a vendor's own cancel tap to it and the only other way to actually
  cancel that order would be restoring it to ready first. `selectable` (set
  by the board only for `preparing` orders while its own batch mark-ready
  mode is on) renders a `Checkbox` (`selected`, `onToggleSelect(order.id)`)
  next to the name/number block — selection state and the bulk `advanceOrder`
  call itself live on `RealtimeOrderBoard`, not here. A non-cancelled order
  shows its payment badge (Paid, Payment claimed or Awaiting payment) and, while unpaid or
  claimed, a Review payment link that opens PayKit's confirm screen in a new
  tab with `return_to` set to this board. Confirming and declining happen in
  PayKit only. A live ticket's status badge sits bottom-right of its bottom
  strip, opposite the waiting time; "Preparing" goes unsaid.
- `use-order-card-actions.ts` — `useOrderCardActions`: the card's status, payment, cancel and undo actions with their toasts; an action that never reaches the server (offline) toasts with a Retry (ignored while a retry runs) and leaves the status as it was; other thrown errors get a plain toast.
- `use-undo-window.ts` — the timed undo window after a status change.
- `use-auto-clear-countdown.ts` — time left before a ready order is auto-completed, for the drain bar.
- `order-card-heading.tsx` — `TicketHeading`: the ticket top block (select box, booth, number, name, more menu).
- `order-card-footer.tsx` — `ticketAge`, `TicketFooter` and `AttentionLine`: ticket aging, the bottom strip and the attention line.
- `order-card-cancel-dialog.tsx` — `CancelOrderDialog`: the confirm-cancel dialog.
- `order-status-badge.tsx` — `OrderStatusBadge({ status })`: a colour-coded
  pill for each `OrderStatus` (pending/confirmed/preparing/ready/completed/
  cancelled), shared by the dashboard board and the customer status page.
  Thin wrapper around `@merqo/ui`'s shared `StatusBadge` (extracted from this
  file, the chosen design target over other kits' plain shadcn `Badge` uses)
  — keeps QKit's own `STATUS_CONFIG` label/colour map, passed through as the
  `config` prop; same rendered markup as before.
  `awaitingArrival` relabels pending "Not here yet" (same colours) for a
  booth that waits for the customer's "I'm here" tap.

`order-card-parts.tsx` builds the ticket menu from the shared `DropdownMenu*` primitives in `@merqo/ui/primitives`; the menu is capped to the available height and scrolls.

## Parent

[components](../README.md)

`order-card.dom.test.tsx` also asserts that the ticket actions (`Mark Ready`, `Mark Picked Up`) are real named buttons and that no button on the card lacks an accessible name.

`order-card-parts.tsx` `TicketItems` adds a "Code X -$Y" line under the items when the order used a discount code, or the order's `discount_label` (for example "Free: Latte") when it has one. The code or label always shows, so the minimal board still tells the kitchen about a free item; the `-$Y` amount shows only when prices are on.

Chit density: the order number is `text-2xl`, action buttons are `h-11` (the 44px touch minimum) and paddings use the compact `px-3` scale, so more chits fit at 100% size. The A-/A+ control still scales everything from 50% to 200%.
