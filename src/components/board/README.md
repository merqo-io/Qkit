# board

## Purpose

The vendor's order ticket and what hangs off it. Rendered by the live order
board and by the completed-orders history. Every step is one tap on one
primary button; there is no undo window, a tap moves the card at once. A
completed ticket leaves the board, so Complete puts up a toast with Undo
(`offerAdvanceUndo`); later, the order detail page has "Move back to ready".

## Flow

- One solid primary button labelled with the next step: Start, Mark ready,
  Complete, or Check payment (asks the board to open its pop-up through
  `onCheckPayment`) while the customer says paid or payment needs
  review.
- On a booth that waits for the customer's "I'm here" tap, a pending card has
  no button and shows "Not here yet". Start appears once they check in. There
  is no "Start anyway".
- The "..." menu holds Move back (not on a completed ticket), Reprint label (only while the label failed) or Print label (a started, paid or free order of a printing booth that has no label), Bump to front, Not
  collected (a Ready order, when no payment is expected), a divider, then the red Cancel order. Paid orders
  have no Cancel order. Cancel asks "Cancel order?" with "Go back" and a red
  "Yes, cancel". When the payment is claimed (the customer says they paid, not
  yet confirmed), the cancel dialog warns that cancelling does not refund them,
  and the no-show dialog (reachable then only if the claim lands while it is
  open) says the order can't be marked as not collected.
- Ready cards with auto-clear on drain the whole primary button.
- Footer: the timer bottom-left (clock icon; a triangle and "· Late" when
  late), the current stage pill bottom-right (Waiting, Not here yet,
  Preparing, Ready, Completed, Cancelled). No timer before arrival; after
  check-in it counts from `orders.arrived_at` (set by `confirmArrival`), not
  `created_at`.

## Attention band

One full-width band at the top, chosen by `ticketAttention` in `@/lib/ticket`:
blue is money (customer says paid), amber is a heads-up (label stuck, Ready
too long and not collected, a later order is done), red is a problem (label
failed; tapping the band reprints).

## Theme

`OrderCard` takes a `theme` prop (`"clean"`, `"ticket"` or `"receipt"`) and
exposes it as `data-card-theme`. Themes are skins over the same markup, flow,
buttons and bands: the card splits into `data-card-part="top"` and `"bottom"`
halves, and the Ticket notches, dashed tear line and Receipt zigzag are drawn by
the `[data-card-theme]` rules at the end of `src/app/globals.css` (radial-gradient
masks, so no border line crosses a cut). Receipt also swaps `TicketItems` for a
till-slip list ("2 x Kopi O", choices as indented "+ " lines). The board passes
the already-resolved theme: `effectiveCardTheme` in `src/lib/card-theme.ts`
reduces a stored Ticket or Receipt to Clean when the plan has no `cardThemes`.

## Contents

- `order-card.tsx` — `OrderCard`: composes the band, heading, items, primary
  action, footer and the cancel and no-show dialogs.
- `order-card.dom.test.tsx` — RTL tests for the flow, menu, cancel dialog,
  bands, timer, payment review, print status, batch select and hydration.
- `order-card-parts.tsx` — `TicketMenu`, `TicketItems` (grid with indented
  add-ons; a "Code X" or discount label line when the order used one) and
  `TicketActions` (the primary button and drain).
- `order-card-heading.tsx` — `TicketHeading` (shows a dashed Test badge beside the name when `order.is_test`): select box, booth dot, the
  34px order number with its accented last digit, name and the menu.
- `order-card-footer.tsx` — `ticketAge`, `TicketFooter`, `StagePill` and
  `AttentionBand`.
- `check-payment-dialog.tsx` — `CheckPaymentDialog`: "Did this payment
  arrive?" with the amount, the customer's screenshot, then Not received (claimed
  payments only) and Yes. With a PayKit warning it shows the warning first and
  "It arrived" leads to a second question about the bank app. After accepting
  with more waiting it offers the next payment. It links to PayKit's confirm
  screen (`return_to` set to this board) as the fallback. The board renders one
  outside the columns (`src/app/dashboard/board-check-payment.tsx`).
  `check-payment-dialog.dom.test.tsx` tests its states.
- `use-payment-check.ts` — `usePaymentCheck`: loads and decides through
  `payment-check-actions.ts`, and ignores a second tap just after the buttons
  change.
- `check-payment-decisions.tsx` — `Decisions`, the answer buttons;
  `check-payment-evidence.tsx` — `Evidence`, the screenshot and amount match;
  `check-payment-types.ts` — the shared state type and button classes.
- `order-card-cancel-dialog.tsx` — `CancelOrderDialog`.
- `order-card-no-show-dialog.tsx` — `NoShowDialog`.
- `use-order-card-actions.ts` — `useOrderCardActions`: advance, move back,
  reprint, bump, cancel and no-show with their toasts, calling `onOwnAction`
  after each one the server accepted, and after an advance it refused or never
  answered; an action
  that never reaches the server toasts with a Retry and leaves the status as it
  was. A confirmed Undo of a Complete puts the ticket's status back itself, in
  case no live update arrives.
- `use-order-card-timing.ts` — `useOrderCardTiming`: the ticking clock, age,
  lateness and the attention band for a card.
- `use-auto-clear-countdown.ts` — time left before a ready order is
  auto-completed, for the drain.
- `order-status-badge.tsx` — `OrderStatusBadge({ status })`: a colour-coded
  pill for each `OrderStatus`, shared by the dashboard board and the customer
  status page.

## Parent

[components](../README.md)

## Customer is here

A pending ticket whose payment is confirmed or not required, on a booth listed by `check-in-booths.tsx` (`CheckInBoothsProvider`), has "Customer is here" in its menu. There is still no Start button before arrival.
