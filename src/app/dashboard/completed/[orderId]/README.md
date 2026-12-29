# completed/[orderId]

## Purpose

Detail page for one of the vendor's own orders, of any status, linked
from the History tab. Lets a vendor troubleshoot: what was ordered, what qkit
recorded for payment and printing, and every status change with its SGT time. Its one action is "Move back to ready", for an
order completed today (by the vendor or by auto-clear), where the day runs to
04:00 SGT.

## Contents

- Payment section also lists the "Pay ref" (the PayNow bank reference, e.g. `KTQD-18DEC`) for
  payment-first orders that carry a `pay_code`.

- `page.tsx`: validates `orderId` (Zod uuid) then reads through the user-session
  client only. An invalid id, a missing order, another vendor's order (RLS hides
  it) and an order older than the plan's history window all return `notFound()`.
  Free plans see orders created since `sgtYesterdayStartIso()`; plans with more
  than one stats range see full history. Outside the window is a plain 404, not
  an upgrade note, so the page never reveals that an older order exists.
- `order-detail-view.tsx`: presentational server component. Shows summary, items
  with options, discount and total, the payment mirror (`payment_method_kind`,
  `payment_status`, `paid_at`; qkit's local copy, paykit is not called; a
  cancelled order still `pending` reads "Not paid"), the
  status timeline (SGT time per step, elapsed time since the previous step, a total from placed to done, a distinct cancelled step, and a load-failure note if the events read fails), the cancel reason for cancelled orders, and a Printing section. An order saved without item details shows a compact `EmptyState`. The Printing section is hidden when
  `print_status` is `not_required`; its "Open in printkit" link is shown only when
  `NEXT_PUBLIC_PRINTKIT_URL` is set and goes to printkit's vendor job history. No printkit
  data is fetched.
- `move-back-button.tsx`: client button, shown by the view only when the order is
  `completed` with `completed_at` on or after `sgtStartOfDayIso()`. Calls
  `revertOrderAdvance` (payment untouched), refreshes on success and toasts a
  refusal or a dropped request.
- `loading.tsx`: skeleton from `src/components/skeletons/`.
- `*.dom.test.tsx`: view and page tests.

Data fetching and shaping live in `src/lib/vendor-orders/order-detail.ts`
(column list without `access_token`/`idempotency_key`, item parsing, timeline
building, SGT formatting, print link, history window).
