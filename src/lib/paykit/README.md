# PayKit

## Purpose

Server-only HTTP client for PayKit's `/api/v1/*` checkout API — the merqo
family's shared vendor payment engine (a separate sibling kit; see
`../../../../paykit/AGENTS.md`). QKit no longer renders its own PayNow QR or
tracks payment state locally end-to-end; this is the seam that replaced
`lib/payments/` (deleted in the PayKit cutover).

## Contents

- `client.ts` — calls PayKit at `NEXT_PUBLIC_PAYKIT_URL` (falls back to
  `https://paykit.merqo.io` when unset). `getVendorConfig(vendorId)` (reads the vendor's payment
  config as PayKit holds it; QKit never writes it, the vendor enters it in
  PayKit's own dashboard. `ok:false` means PayKit did not say, which is not
  the same as nothing on file), `createCheckout({vendorId,
amountCents, orderRef, expiresAt, returnUrl?, title?, paymentReference?})` (`paymentReference` is the readable PayNow bill reference, sent as `payment_reference` only when set; idempotent on `orderRef` — safe to call again for
  the same order and get back the same transaction; `expiresAt` is sent as
  `expires_at`, the time QKit gives up on the order (`paymentDeadline` in
  `@/lib/orders`, `created_at` + 30 minutes), required so no caller leaves it
  out, and PayKit keeps the first value it stored on a replay; with `returnUrl` the
  answer carries `payUrl`, PayKit's hosted pay page, and each such call
  retires the previous pay link; `status` is where the payment stands in
  PayKit),
  `unclaimCheckout(id)` (customer "Tapped by mistake? Undo" — reverts `claimed` back to `pending`;
  idempotent on `pending`, and PayKit itself refuses to revert a `confirmed`
  transaction, echoing that status back unchanged),
  `getCheckoutByOrderRef(orderRef)` (finds the transaction PayKit already
  holds for an order, without creating one, and the vendor that owns it; a 404 means PayKit has none),
  `getCheckoutEvidence(id)` (the screenshot address, signed for 300 s, the
  amount signal and `accept_warning`; an answer without that field fails
  rather than reading as "no warning"),
  `sendVendorDecision(id, vendorId, "confirm" | "decline")` (409 when the
  payment can no longer move there; never use `unclaimCheckout` to decline,
  PayKit reads that as the customer's own Undo),
  and `getBookingStatus(bookingId)` (read-only booking status — deposit/balance
  amounts, event date, and whether each is confirmed — for the "booking
  status" section on an event-mode booth's dashboard; the vendor pastes
  their own `paykit_booking_id` into the booth, this never looks a booking
  up by name/phone/date). Every
  function returns a `PaykitResult<T>` (`{ok:true,data}` |
  `{ok:false,status,error}`) and never throws; the shared `paykitRequest`
  helper reads `PAYKIT_KIT_SECRET` at request time (not import time; see the blank `.env.example` configuration template) and
  bearer-authenticates as `Authorization: Bearer qkit:<secret>`, validating
  every response body against a local Zod schema mirroring the wire contract
  in PayKit's own API schemas module. Every `vendorId`/`transactionId`
  interpolated into a request path is `encodeURIComponent`'d, so a value
  containing `/`, `?`, or `#` can't add extra path segments or query params
  to the request PayKit actually receives.
- `payment-setup.ts` — `vendorPaymentSetup(vendorId)`: what the vendor has
  on file in PayKit, as one of five states the booth form can show:
  `unreachable`, `none`, `paynow`, `link` or `image`, the last three with the
  vendor's own name for it (payee name or label). No UEN, mobile number, link
  or image address is carried, so none reaches the browser. `setupKind(setup)`
  is the kind a booth's `{kind}` marker takes from it (`paynow`, `pointer` or
  null). Vendor-wide, not per booth. A config only counts when usable: PayNow
  needs a payee name and a UEN or mobile, a pointer needs a link or image;
  otherwise it reads as `none`.
- `setup-url.ts` — `paykitSetupUrl(returnTo, base?)`: PayKit's `/dashboard/config`
  with `return_to` set through `searchParams` (so it is encoded). Shared by the
  Go live card's server render and the booth form's Payment section.
- `review-url.ts` — `paykitConfirmUrl(orderId, returnTo)` (PayKit's confirm
  screen for an order, keyed on `kit=qkit` and `order_ref`) and
  `paykitCounterUrl(transactionId, returnTo)` (the walk-up counter page).
- `review-url.test.ts` — both URLs, with and without `return_to`.
- `use-return-to.ts` — `useReturnTo()`: the current page address for
  `return_to`, null on the server render.
- `setup-url.test.ts` — base, encoding and query-string safety.
- `payment-setup.test.ts` — each state, the three causes of `none`, that no
  identifier is carried, and `setupKind`.
- `reconcile.ts` — server-only. `applyPaykitStatus` applies what PayKit holds
  to one order (used by the callback route), and `matchesOrder` is its vendor
  and amount check. `reconcileOrder(orderId, vendorId, {onlyMoney})` is the
  repair for a lost callback: it reads PayKit (3 s timeout, never creating a
  checkout), applies the answer and reports `confirmed`, `claimed`, `unpaid`
  or `unknown` (`unpaid` for a 404 only when it is PayKit's own `Not found`
  body; `onlyMoney` never clears a claim). On a `completed` order only the
  payment mirror is written: no number, start, print or alert. Callers:
  `reconcilePayments` (board poll, one run per vendor per 25 s, orders between
  a minute and 6 hours old: first open QR orders, at most 10 a run, `pending`
  before `claimed`, oldest first within each, each at most every 2 minutes;
  then, from a separate query over the whole 6 hours, walk-ups and completed
  orders, at most 2 lookups a run, each order at most every 10 minutes. A cash
  walk-up is stored like a PayKit one and stays `pending`, so none can be left
  out: completed and claimed orders take one turn a run and open pending
  walk-ups the other (both when one group is empty), each group in rotation,
  `late-turns.ts`), the customer pay step (`payStep`,
  when PayKit says money was sent), `sweepAbandonedPayments`
  (cancels only on `unpaid`) and `cancelOrder` (refuses on `confirmed`, and on
  a `claimed` that QKit still showed as `pending`). The two background callers
  share one cap across all vendors (`background-lookups.ts`). The database job
  `qkit.sweep_stale_orders` cannot call PayKit: while `/api/cron/payment-check`
  is running it waits 24 hours before cancelling an unpaid order, and otherwise
  cancels at 30 minutes, so then it can cancel a paid order whose claim
  callback was lost.
- `cancel-unpaid.ts` — server-only. `cancelIfUnpaid` is the check-then-cancel
  step of `sweepAbandonedPayments` and the scheduled payment check: it cancels
  only on `unpaid`, only an order still unpaid, pending, from the QR page and
  older than the cutoff, and logs the status change. `cancelUnpaidInTurn` runs
  it over a list for both: one lookup per order every 10 minutes on a key the two
  share, a given number of lookups per run, and no recheck window spent on an
  order the shared cap turns away. It reports a database or limiter failure.
- `background-lookups.ts` — server-only. `takeBackgroundLookup` is the cap of
  60 background PayKit lookups a minute across all vendors; it refuses when the
  cap is used up or the limiter errors, and the caller ends its run.
  `backgroundLookupState` and `takeBackgroundLookupState` look at and take from
  the same cap, keeping those two cases apart. Lookups a
  customer or vendor is waiting on do not use it. `takeLateBackgroundLookup` is
  asked first for walk-ups and completed orders: at most 15 of the 60.
- `late-turns.ts` — server-only. `nextTurns` / `passTurn` rotate through those
  orders with a cursor per vendor and group, held in the server instance (a new
  instance starts at a random place), so passing over an order costs no
  database call.
- `late-turns.test.ts` — wrapping, orders joining and leaving, separate lanes.
- `background-lookups.test.ts` — the cap's key, limit and window.
- `cancelled-payment-alert.ts` — `alertIfPaidOrderCancelled` sends the vendor
  one Telegram message when money arrives for a cancelled order, then records
  `paid_after_cancel` in `ops_events`. A failed send records
  `paid_after_cancel_unsent` and a later call tries again. Never throws.
- `cancelled-payment-alert.test.ts` — merqo's `sent: false` answer is recorded
  as unsent.
- `transaction-for-order.ts` — `transactionIdForOrder({vendorId, amountCents,
orderRef, expiresAt})`: the paykit transaction id for an order. qkit stores none, so
  every action that claims, undoes or confirms a payment gets it here. It
  looks the transaction up and creates a checkout only when PayKit has none
  (404) or has no lookup route (405). Creating re-renders from the vendor's
  current payment config and is refused once that config changed, so calling
  create first left an order already awaiting payment impossible to settle.
  A found transaction is refused when its vendor or its amount differs from
  the order's. `expiresAt` is passed to `createCheckout` and used only when
  it creates.
- `transaction-for-order.test.ts` — found, vendor mismatch, amount mismatch, the two fallback
  statuses, a failed fallback, and that any other lookup failure creates
  nothing.
- `client.test.ts` — tests the missing-secret degrade path (no network call),
  the bearer header/URL shape, response mapping for each endpoint, non-2xx
  error-body surfacing, network-failure handling (never throws), and that
  every path-interpolated id is percent-encoded.

## Connectivity

Called from: `src/app/dashboard/booths/actions.ts` (`saveBooth`, via
`vendorPaymentSetup`, for the kind the booth's marker should carry),
`src/app/dashboard/booths/[boothId]/page.tsx` and `new/page.tsx` (via
`vendorPaymentSetup`, for the Payment section's summary; the edit page also
calls `getBookingStatus`,
prefilling `BookingStatusSection`), `src/app/order/[boothId]/
[orderNumber]/page.tsx` and `payment-actions.ts`
(`createCheckout` on the pay page; `transactionIdForOrder` then `unclaimCheckout` in the actions, customer side), and
`src/app/dashboard/walkup-actions.ts` (`createCheckout` for the walk-up counter link).
`PAYKIT_KIT_SECRET` / `NEXT_PUBLIC_PAYKIT_URL` are the two env vars this
module reads — see `.env.example` for what they must equal on PayKit's side.

## Parent

[lib](../README.md)

## Payment review

The customer's screenshot and "I've paid" tap happen on PayKit's hosted pay page, not through this client: there is no `claimCheckout`. `createCheckout` with `returnUrl` is how a customer reaches it; PayKit checks `returnUrl` against the origin registered for QKit (`kit_api_keys.return_origin`) and answers 400 when it is not on it.

The vendor reviews proof and accepts or declines in the board's Check payment pop-up (`src/app/dashboard/payment-check-actions.ts`), which asks PayKit to do it; the payment logic and warning wording stay PayKit's. The pop-up links to PayKit's own confirm screen (`review-url.ts`) as the fallback. QKit learns the outcome from the status callback at `src/app/api/paykit/payment-status`.
