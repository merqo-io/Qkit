# payment-status

Printing policy (2026-10-27): placement and payment claims never queue labels. Confirmed payments queue after the local payment mirror is written; non-payment orders queue after vendor Start. The helper rechecks current status and printing opt-in. Migration `0107` makes new printing-enabled non-payment orders wait for Start, including walk-ups. Customer arrival records `confirmed` fulfillment on these booths so Start stays available. PrintKit deduplicates by order UUID. See `docs/meta/2026-10-27-printing-stage-gate.md`.

## Purpose

Inbound callback PayKit fires after a claim, unclaim or confirm commits, so an
order learns about a payment change that QKit did not cause itself. It is the
seam the later separation phases rely on: a customer who pays on a page hosted
by PayKit, and a payment PayKit confirms by itself.

## Contents

- `route.ts` — `POST(request)`. Guarded by `paykitCallbackBearerOk()`
  (constant-time check of `PAYKIT_CALLBACK_SECRET`) and a rate limit of 120 a
  minute per address. Reads **only** `order_ref` (a QKit order id) from the
  body; `transaction_id` and `status` are sent and ignored. It then asks PayKit
  for the order's transaction (`getCheckoutByOrderRef`), refuses one whose
  vendor differs from the order's booth's vendor or whose amount differs from
  the order's total, and applies the status PayKit answered with:
  - `claimed` or `confirmed` on an order with no number: `finalizePaidOrder`
    (number, vendor alert, mirror, then print only when confirmed).
  - `claimed` or `confirmed` on a numbered order: `writePaidMirror`.
    `confirmed` sets `paid_at` and queues an eligible label.
  - `confirmed` also starts a `pending` order (`preparing`, with an
    `order_status_events` row, actor null), but only when this callback moves
    `payment_status` to confirmed and the booth does not use arrival
    confirmation. A repeat callback, a started or cancelled order, or an
    order the vendor undid to pending never starts. The confirm and the
    start are one guarded update (`pending`, not yet confirmed), so a failed
    write returns 503 and the retry still starts the order. A confirmation reaches `payment_status` through this callback or the shared reconcile;
    the vendor confirms and declines in the board's Check payment pop-up or in
    PayKit.
  - `pending`: a `claimed` mirror goes back to `pending`.
  - A cancelled order, and an order that never took payment, are left alone
    and logged. When PayKit holds `claimed` or `confirmed` money for a
    cancelled order, the vendor is told once (`alertIfPaidOrderCancelled`).
  - The apply and match logic lives in `@/lib/paykit/reconcile`, shared with
    the board's reconcile, sweep and cancel.
  - Rejections are recorded as `webhook_rejected` in `ops_events` (ref = order
    id): `transaction_missing` (PayKit holds no payment) and
    `transaction_mismatch` (vendor or amount differs), both against the booth's
    vendor. A wrong secret records `signature_invalid` only when the unverified
    body names a real QKit order; the vendor is read from QKit's own tables,
    never the body, behind a separate 20 a minute limiter. A body without a
    valid `order_ref` (the only schema failure) has no vendor and records
    nothing.
- `route.test.ts` — the gate (401, 429, 400, 404, 503), the read-back
  (PayKit unreachable, no transaction, vendor mismatch, amount mismatch, a
  forged or stale body), each rule above, the start on a fresh confirm, no start on a repeat or in an arrival-confirmation booth, a failed start, and each
  `webhook_rejected` record.

## Connectivity

One caller: PayKit's `src/lib/kit-callback.ts`, which posts to the
`callback_url` stored on QKit's `paykit.kit_api_keys` row.

Answers: 200 `{ok:true}`; 200 `{ok:true, ignored}` for an order left alone;
400; 401; 404 unknown order; 409 when PayKit's transaction is missing or does
not match the order; 429; 503 when the database or PayKit could not be
reached. On 409 and 503 nothing is changed.

Because the status is read back, a replayed, reordered or forged body cannot
set a status PayKit does not hold, and no timestamp is needed to order events.
PayKit does not retry. A lost callback is repaired from QKit's side: an open
board asks PayKit about orders still awaiting payment and under 6 hours old
(`reconcilePayments`), and the unpaid sweep and `cancelOrder` ask before
cancelling. Limits remain: an order older than 6 hours is not repaired by the
board. With no board open, `/api/cron/payment-check` asks PayKit about orders
unpaid for over 30 minutes before cancelling them. While it runs, the database
job `qkit.sweep_stale_orders`, which cannot call PayKit, waits 24 hours; when
it does not run, that job cancels at 30 minutes and can cancel a paid order
whose claim callback was lost. And a callback lost for an order that is already cancelled
or completed is not replayed, so that vendor is not alerted.

The read from PayKit and the write to the order are not one step. A status that
changes in PayKit in between (a customer who undoes and claims again within the
few seconds a slow lookup takes) can leave the mirror one step stale until the
next callback or action. The mirror is never moved past what PayKit held at the
time of the read.

This route never creates a checkout. It calls `getCheckoutByOrderRef`
directly, not `transactionIdForOrder`, which would create one.

## Parent

[PayKit](../README.md)

The body is parsed by `readBody`, which returns the validated body or the error response.
