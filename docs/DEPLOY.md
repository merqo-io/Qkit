# qkit — Deploy Notes

qkit runs on the **shared Merqo Supabase project** (same one as loopkit/merqo),
in its own `qkit` schema.

## Notes

- **test orders (`0152_orders_is_test.sql`)**: apply it on staging and prod
  BEFORE the code deploys. The shared order column list and the
  `is_test = false` filters fail at runtime until the column exists, which
  breaks the board, history and admin.
- **qkit-loopkit auto-award**: apply merqo's `0008_kit_events.sql` first,
  then this repo's `0051_emit_order_completed.sql`. Set
  `NEXT_PUBLIC_LOOPKIT_URL` in Vercel env before deploying the order-status
  page change, or the earn link silently never shows (fails closed).
- **printkit integration**: `NEXT_PUBLIC_PRINTKIT_URL` and `PRINTKIT_KIT_SECRET`
  (outbound, `src/lib/printkit/client.ts`) and `PRINTKIT_CALLBACK_SECRET`
  (inbound, `src/app/api/printkit/print-status/route.ts`) are all required
  for the print-job integration to actually work — every one of them fails
  closed and silently when unset, so a missing var looks like a correctly
  configured feature that just never fires rather than an error. Set all
  three in Vercel env before relying on the "Print failed" dashboard badge.
  See `.env.example` for what each one guards.
- **cron**: no Vercel crons remain (the proof-storage drain was removed with the
  legacy payment-proof storage), and `CRON_SECRET` has been removed from the
  Vercel project in Production and Preview. The one scheduled route is called
  by the database instead: see "Scheduled payment check".
- **paykit callback**: `PAYKIT_CALLBACK_SECRET` (inbound,
  `src/app/api/paykit/payment-status/route.ts`) is the secret paykit presents
  when it reports a payment change. It must equal `callback_secret` on qkit's
  row in `paykit.kit_api_keys`, whose `callback_url` is this deployment's
  `/api/paykit/payment-status`. Production only: paykit holds one callback
  address per kit. Unset, the route answers 401 to everything and paykit's
  reports are dropped; ordering and paying still work, because qkit's own
  actions write the same status.
- **Telegram vendor alerts (2026-08-16, Phase A2)**: qkit's own Telegram bot
  (and its one-time `setWebhook` registration) was retired — vendor order
  alerts now route through merqo's shared bot via `notifyVendor`
  (`MERQO_BASE_URL`/`MERQO_CUSTOMER_SECRET`, already set for the customer
  Telegram-connect feature — see `.env.example`). No webhook, no bot token,
  nothing to register on this repo's side anymore. Every vendor who'd
  linked qkit's own bot must
  reconnect once via merqo's `/profile` page — see
  `docs/superpowers/specs/2026-08-16-vendor-telegram-connect-design.md`.

## Scheduled payment check

`POST /api/cron/payment-check` asks PayKit about pay-first orders unpaid for
over 30 minutes and cancels only those it holds no money for. Migration
`0155_payment_check_cron.sql` has pg_cron call it every 5 minutes. The code and
the migration are safe in either order: until a run succeeds there is no
heartbeat, and unpaid orders are cancelled at 30 minutes without asking PayKit.

Do this once per environment (staging, then production), only where PayKit is
configured. Without PayKit every check ends "unknown", and unpaid orders are
held for 24 hours.

1. In Vercel set `QKIT_CRON_SECRET` (a long random value, server only,
   different per environment) and redeploy.
2. Apply `0155_payment_check_cron.sql`.
3. In the SQL Editor create the two Vault entries:

   ```sql
   select vault.create_secret('https://<host of this environment>/api/cron/payment-check', 'qkit_payment_check_url');
   select vault.create_secret('<the QKIT_CRON_SECRET value>', 'qkit_payment_check_secret');
   ```

4. After 5 to 10 minutes, check that it runs:

   ```sql
   -- last_ok_at should be under 10 minutes old.
   select * from qkit.job_heartbeats;
   -- The job firing. "succeeded" does not mean a request was sent.
   select d.status, d.return_message, d.start_time
   from cron.job_run_details d join cron.job j using (jobid)
   where j.jobname = 'qkit-payment-check'
   order by d.start_time desc limit 5;
   -- The answers: 202 is right, 401 a wrong secret, 503 an unset variable.
   select status_code, error_msg, created
   from net._http_response order by created desc limit 5;
   ```

The migration does not fail when `pg_net` or `pg_cron` cannot be enabled: it
only raises a notice, which the SQL Editor may not show. If `cron.job` has no
`qkit-payment-check` row
(`select * from cron.job where jobname = 'qkit-payment-check';`) or the `net`
schema is missing (`select to_regnamespace('net');` returns null), enable both
extensions under Database > Extensions and run
`0155_payment_check_cron.sql` again; it is safe to re-run.

To turn it off, run `select cron.unschedule('qkit-payment-check');`. The
heartbeat goes stale within 15 minutes and unpaid orders are cancelled at 30
minutes again. To turn it back on:
`select cron.schedule('qkit-payment-check', '*/5 * * * *', 'select qkit.request_payment_check()');`.
To change the secret, change it in Vercel, redeploy, then run
`select vault.update_secret(id, '<new value>') from vault.secrets where name = 'qkit_payment_check_secret';`.

## Scheduled job health

`/admin/schema` lists every `qkit-` database job with a state: OK, last run
failed, no recent success, switched off, no run recorded yet, missing, or (for
the payment check) not set up or not reporting. Check it after a deploy. It
needs `0157_cron_health.sql`, applied by hand in the SQL Editor; that file also
schedules `qkit-cron-history-purge`, which removes `qkit-` run history older
than 7 days from `cron.job_run_details`, keeping each job's newest run and newest
success. As with the payment check, a failure to schedule is
only a notice, so a missing purge job shows on the page as missing.

## Production vs Preview environment variables

Vercel deploys only `main` and `staging` from git (`git.deploymentEnabled` in
`vercel.json`): other branch and PR previews are off to stay inside the Hobby plan's daily deployment
cap. CI's build job still proves every PR builds. To get a preview for a branch,
run `vercel` from the branch checkout for a one-off `*.vercel.app` deploy, or
temporarily add the branch to `vercel.json`. Preview deploys (`*.vercel.app`)
and Production (`*.merqo.io`) share the same Vercel project but must **not**
share every env var value — some are Production-only by design:

- **`NEXT_PUBLIC_AUTH_COOKIE_DOMAIN`** — set to `.merqo.io` in **Production
  only**. Leave unset for Preview/Development. If set on Preview, the
  Supabase auth cookies (including the PKCE `code_verifier`) get written
  with `Domain=.merqo.io`, which browsers silently reject on a
  `*.vercel.app` host — Google OAuth then fails with `/login?error=oauth`
  on every preview deploy, with no error logged anywhere but a client-side
  `exchangeCodeForSession` failure (zero `/token` requests ever reach
  Supabase — that's the tell if this regresses). Hit and fixed 2026-08-13;
  see `src/app/auth/callback/route.ts` for the (now-logged) failure path.
  Check this env var's environment scoping in the Vercel dashboard whenever
  cross-kit SSO config changes — it's a dashboard setting, not something
  `.env.example` enforces.

**Database**: Preview uses a separate staging Supabase project, not
production. The `staging` branch (kept on `main` by the `staging sync`
workflow) is served at `qkit-staging.merqo.io`, and every Preview deploy
calls merqo's staging host (`staging.merqo.io`). The setup steps, the
full list of `Preview` env vars and the end-to-end check live in merqo's
`docs/STAGING.md`. qkit's `Preview` scope overrides:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
  `SUPABASE_SECRET_KEY`: the staging project.
- `MERQO_BASE_URL`: `https://staging.merqo.io`.
- `NEXT_PUBLIC_PAYKIT_URL`, `NEXT_PUBLIC_PRINTKIT_URL`,
  `NEXT_PUBLIC_LOOPKIT_URL`: each kit's `<kit>-staging.merqo.io` host.
- `MERQO_CUSTOMER_SECRET`, `MERQO_METRICS_SECRET`,
  `MERQO_PROVISION_SECRET`: staging-only values, never the production ones.
- `PAYKIT_KIT_SECRET`, `PAYKIT_CALLBACK_SECRET`, `PRINTKIT_KIT_SECRET`,
  `PRINTKIT_CALLBACK_SECRET`: staging-only values matching qkit's rows in
  the staging `paykit.kit_api_keys` and `printkit.kit_api_keys` (each
  kit's `supabase/seed/staging-kit-keys.sql`). Until paykit or printkit is
  on staging, leave that kit's pair unset on Preview: payment or printing
  then stays off (fails closed).
- `NEXT_PUBLIC_AUTH_COOKIE_DOMAIN`: `.merqo.io` for Git branch `staging`
  only, so one sign-in covers the staging hosts. Never on other previews.

Vercel Deployment Protection is off on this project: it still challenged
the branch-assigned staging domain. Vercel's git integration deploys the
`staging` branch whenever a PR merges into it. After a `staging` -> `main`
promotion the `staging sync` workflow only fast-forwards `staging` to main's
commit; it does not trigger a deploy.

### After the promotion merge: verify, and promote if Staged

"Auto-Assign Custom Production Domains" is enabled on the project (checked
2026-12-03 via the Vercel API: `autoAssignCustomDomains: true`). A push to
`main` builds a Production deployment that is aliased to `qkit.merqo.io` as
soon as the build is Ready, with no manual step. Observed on the `staging` ->
`main` merge of 2026-12-03 (Qkit#530): the new production deployment already
served `qkit.merqo.io`, and `vercel promote` answered 409 "already the current
production deployment". An earlier version of this doc said the setting was
disabled on purpose; that was wrong or has since been reverted.

Whoever merges the `staging` -> `main` promotion finishes the release:

1. Verify on the real domain, not the `*.vercel.app` URL: open
   https://qkit.merqo.io and check something that changed in the release (a new
   route returning 200, changed copy). Sign-in does not work on `*.vercel.app`
   hosts (cookie domain, above).
2. Only if `qkit.merqo.io` still shows the old build: in Vercel > qkit >
   Deployments, find the Staged Production deployment for the merge commit,
   then row "..." menu > Promote and confirm. CLI equivalent:
   `vercel promote <deployment-url-or-id>`. Promotion is instant, no rebuild.
   The same Promote action rolls back to an earlier production deployment.

A Staged deployment uses production env vars and the production database, so it
can be smoke-tested on its own URL (public pages only) before promoting.

Load staging's schema with `scripts/staging-migrate.sh`, not
`supabase db push`: every kit shares one migration history table and
reuses the same version numbers.

After applying migrations by hand to hosted staging or prod, confirm the
database matches the migrations with the hosted schema drift check. It lives
in the merqo repo (`merqo-io/Merqo`) as the `schema fingerprint` workflow
(`.github/workflows/schema-fingerprint.yml`). It runs every Monday and on
demand (Actions > schema fingerprint > Run workflow), so run it after applying
qkit migrations. It builds the expected schema from every kit's `main`
migrations, fingerprints hosted staging and prod through a read-only
`drift_reader` role, and compares them. It only reports; it never applies
anything. On drift the run goes red and opens or updates one `schema-drift`
issue in `merqo-io/Merqo`; a clean run closes it.

Because the expected side comes from qkit `main`, a migration applied to a
hosted database while it is only on qkit `staging` shows as drift until the
`staging` -> `main` promotion merges. That is expected. Intentional exceptions
go in merqo `scripts/schema-drift-known.txt`; the full procedure is in merqo
`docs/SCHEMA-DRIFT.md`.
