# api/cron/payment-check

## Purpose

The scheduled payment check: with no order board open, nothing else asks PayKit
about a pay-first order whose payment callback was lost, so one is asked for
here before the order is cancelled.

## Contents

- `route.ts`, `POST(request)`. Guarded by `Authorization: Bearer
<QKIT_CRON_SECRET>`, compared in constant time. 503 when the secret is unset,
  401 for a wrong or missing header, otherwise 202 at once; the work runs in
  `after()`. It takes no other input.
- `route.test.ts`.

## Behaviour

- Reads unpaid (`payment_status = pending`) pending QR orders older than 30
  minutes across all vendors, oldest first, and passes them to
  `cancelUnpaidInTurn` (`@/lib/paykit/cancel-unpaid`): only an `unpaid` answer
  cancels.
- A run makes at most 20 lookups inside a time budget, each also counted
  against the shared background lookup cap. An order is asked about at most
  once in 10 minutes, by this route or the board sweep, and a run resumes after
  the last order reached, so orders PayKit cannot answer for do not starve newer
  ones. An order the cap turns away stays due.
- A run that hits no database or lookup limiter error writes `qkit.job_heartbeats`
  (`payment-check`), also when there was nothing to check or a cap ended it.
  While that row is under 15 minutes old, `qkit.sweep_stale_orders` waits 24
  hours instead of 30 minutes before cancelling an unpaid order.

## Connectivity

Called by the pg_cron job `qkit-payment-check` through pg_net (migration 0155).
Setup, checks and switching it off: `docs/DEPLOY.md`.

## Parent

[api](../../README.md)
