# qkit — Operations Runbook

Symptom-level triage for live-event issues. For a bad app deploy or a bad
migration specifically, see `ROLLBACK.md` instead — this doc is about
day-to-day operational symptoms, most of which need no code change at all.

## Self-serve, no dev needed

| Symptom                                                        | Fix                                                                                                                                                                                               |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A vendor's order is stuck in one status                        | The **vendor** advances/cancels it from their own dashboard board — this is normal vendor self-service, not an admin action. If they say they can't, check they're signed in as the right vendor. |
| Whole site / a booth page 500s right after a deploy            | Vercel dashboard → Deployments → find the last known-good one → "..." → **Promote to Production**. Instant, no rebuild. See `ROLLBACK.md`.                                                        |
| Customer says login redirects to `/login?error=oauth`          | They're on a preview (`*.vercel.app`) link, not `qkit.merqo.io`. `NEXT_PUBLIC_AUTH_COOKIE_DOMAIN` is Production-only by design (2026-08-13 incident) — send them the real domain.                 |
| Need to comp/extend a vendor's pass, resolve a support message | Already self-serve at `qkit.merqo.io/admin` — vendor detail page has Grant pass / Downgrade / Revoke; Feedback tab surfaces support messages.                                                     |
| Vendor asks to reconnect Telegram alerts                       | They reconnect once via merqo's own `/profile` page — old qkit-bot links don't carry over (Phase A2 migration, 2026-08-16), this is expected, not a bug.                                          |

## Check an env var before assuming a bug

These integrations **fail silently** by design — a missing/wrong secret looks
exactly like "the feature just doesn't fire," not an error. Before treating
any of these as a bug, check the var is set on Vercel → Production first:

| Reported symptom                                         | Env var to check                                                                                     |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| PayNow / checkout doesn't show for a booth               | `PAYKIT_KIT_SECRET`                                                                                  |
| A payment changed in paykit but the order did not follow | `PAYKIT_CALLBACK_SECRET`, and `callback_url` / `callback_secret` on qkit's `paykit.kit_api_keys` row |
| Order never auto-prints                                  | `PRINTKIT_KIT_SECRET`, `PRINTKIT_CALLBACK_SECRET`, `NEXT_PUBLIC_PRINTKIT_URL`                        |
| No Telegram ping to vendor or customer                   | `MERQO_CUSTOMER_SECRET`, `MERQO_BASE_URL`                                                            |
| "Earn a stamp" link missing on order-status              | `NEXT_PUBLIC_LOOPKIT_URL`                                                                            |

## Releasing: staging, then main

Changes go into `staging` first and reach production by promoting `staging` to
`main`. Vercel's git integration deploys both branches: `staging` to
`qkit-staging.merqo.io` (staging Supabase) and `main` to `qkit.merqo.io`. Branch
and PR previews are off.

1. Open the PR into `staging`; CI runs on it.
2. For a new file under `supabase/migrations/`, apply only that file to the
   staging project, from the PR branch checkout, with `STAGING_DB_URL` set to the
   staging session pooler URI (merqo's `docs/STAGING.md`, setup step 2):
   `docker run --rm -e STAGING_DB_URL -v "${PWD}:/repo:ro" postgres:17.6-alpine sh /repo/scripts/staging-migrate.sh supabase/migrations/<new-file>.sql`.
   The migration header says whether it goes in before or after the code is live.
3. Merge the PR, then test on `qkit-staging.merqo.io`. The sign-in cookie only
   works on merqo.io hosts, so do not test on a `*.vercel.app` link.
4. Promote with a PR from `staging` to `main`, merged as a merge commit (never
   squash or rebase) so `staging-sync` can fast-forward `staging`.
5. Apply the same migration file to production (Supabase SQL Editor), in the
   order its header says.
6. Check the change on `qkit.merqo.io`. If the deployment shows as Staged,
   promote it in Vercel (see `DEPLOY.md`).

## Payment incident codes

In `qkit.ops_events` (the admin vendor view shows recent ones). `ref` is the
order id.

- `paid_after_cancel` (`action_error`): money arrived for a cancelled order.
  The vendor was sent one Telegram message. The vendor checks the payment in
  PayKit and refunds the customer directly.
- `paid_after_cancel_unsent` (`action_error`): the same, but the send was
  attempted and failed. It is retried only if PayKit or QKit sees the payment
  again, so tell the vendor if no `paid_after_cancel` event follows.
  A vendor with no Telegram link lands here too.
- What "sent" means: `paid_after_cancel` says the message was handed to merqo,
  not that it arrived. merqo can answer `sent: true` when Telegram rejected the
  message. An alert can also be lost with no event at all if the process dies
  mid-send, and a slow send can be recorded as unsent and then repeated.
- `transaction_mismatch` (`webhook_rejected`): PayKit's payment for the order
  has another vendor or amount, so qkit did not apply it. Needs a dev.
- `transaction_missing` (`webhook_rejected`): PayKit sent a callback for an
  order it holds no payment for. Needs a dev.

A customer who paid but whose order shows as cancelled for non-payment, with
no `paid_after_cancel` event: the scheduled payment check asks PayKit before
it cancels, and while it runs the database job `qkit.sweep_stale_orders` waits
24 hours. Without a `payment-check` heartbeat from the last 15 minutes that job
cancels at 30 minutes without asking, so an order whose claim callback was lost
can still be cancelled. Refund or remake the order, then check the heartbeat
(`DEPLOY.md`, "Scheduled payment check").

## When it actually needs a dev (me)

- The env var above is confirmed set correctly and the feature still doesn't
  fire.
- A 500 that Promote-to-Production doesn't fix (points at a bad migration,
  not a bad deploy — see `ROLLBACK.md`'s DB section).
- Anything not covered above, or a genuinely new failure mode.

Hand over: exact error text, timestamp, vendor/booth name. Check
`qkit.merqo.io/admin`'s "Stuck Orders" tile and the vendor's "Last order"
timestamp first — both require authenticated platform-admin access and narrow
down whether it's one vendor or the whole platform.

## Parent

[docs](README.md)
