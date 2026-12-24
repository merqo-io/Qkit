# qkit sweep, round 2: specs

Each slice is one branch and one PR into `staging`, with its tests and docs. No
two slices share a file except `CHANGELOG.md` and folder READMEs. Numbers marked
(J) are judgement calls and easy to change. File and line pointers are a starting
point, not a contract: check them against the branch being built.

## Shared rules

- Code must work both before and after its migration is applied: migrations are
  run by hand after the code deploys.
- "Schema set" below means the migration plus
  `src/lib/admin/schema-expectations.ts`, `src/lib/db-types/*`,
  `supabase/migrations/README.md` and pgTAP, all in the same PR.
- Use `@merqo/ui` at the pinned commit first; no pin bump. Never pass functions
  or components to it from a Server Component.
- No em dash in UI copy. Comments explain why.

## Order of work

At most three builders at once.

1. S-A, S-B, S-C
2. S-D, S-G, S-I
3. S-E, S-J, S-K
4. S-F, H1
5. H2

Migration order is number order. S-D lands before S-J
(`realtime-order-board.dom.test.tsx`) and S-K (`settings/*-section.tsx`), S-B
before S-D, S-E before H2, and S-J before the fourth festive slice
(`dashboard/layout.tsx`). H1 touches `o/[code]/notify.ts` and reprint, so
coordinate with any open print-recovery work.

## S-A Booth and menu saves never undo a sold-out or pause

Files: `dashboard/booths/{actions.ts,use-booth-save.ts,booth-form.tsx}`, menu
manager and menu page, `lib/schemas.ts`. No migration.

1. The menu editor holds the `menu_revision` it loaded and sends it; the server
   compares that, not one read at save time (`actions.ts:494-518,564-590`). On a
   mismatch nothing is written, the draft stays on screen, and an inline message
   says the menu changed elsewhere, with a "Reload latest" action that remounts
   the editor with `key={revision}` in `[boothId]/menu/page.tsx`. Every
   successful save returns the new revision, including library saves,
   `seed-sample-menu.ts` and `saveModifierGroups`. Save menu items before
   categories, not in parallel (`menu-manager.tsx`).
2. The booth form sends `is_active` only when the vendor changed it. The schema,
   the open-booth cap check and `syncPrintLocation` accept it as optional.
3. The open-booth cap is checked only when a booth goes from closed to open.
4. A bad menu item returns which item and what is wrong ("Item 3: add a name"),
   shown with `FormError`.

Done: a two-tab test (sold out in one, save in the other) keeps the sold-out
state; editing a booth name while over the cap saves.

## S-B Walk-up order dialog keeps the cart and cannot double-submit

Files: `dashboard/walkup-actions.ts`, `walkup-order-{dialog,summary}.tsx`,
`walkup-menu-grid.tsx`, migration for `place_walkup_order` (schema set 0153).

1. With items in the cart, an outside tap does not close the dialog; Cancel, X
   and Escape ask first with the shared confirm dialog. An empty cart closes at
   once.
2. On phones the total and Place order button stay visible while the menu
   scrolls.
3. One UUID per cart, kept across retries, renewed after success or a cart
   change. Redefine `place_walkup_order` from 0152: drop the 7-argument
   signature, create the 8-argument one with `p_idempotency_key` (optional,
   default null, so old callers work), revoke again and re-grant `authenticated`.
   Use `orders.idempotency_key`, unique `(booth_id, key)` from 0030 (the 0118
   purge is compatible). Lock the booth and look up the replay after the
   ownership check, before rate limit, numbering and discount. The action must
   not print or notify again for a replay, and falls back to the old signature
   on `PGRST202`.
4. The same function stores each line rebuilt from known keys, with quantity as
   a number.
5. Menu search uses `SearchField`.

## S-C History and totals count only real orders

Files: `lib/vendor-orders/{query,statement}.ts`, `completed/order-history.tsx`,
`completed/statement-data.ts`, `completed/statement/route.ts`, `insights/*`,
`stats/queries.ts`. No migration.

1. Leave out test orders and never-claimed checkouts from History, CSV, Overview
   and stats. Keep rows where `order_number` is not null or `payment_status` is
   `claimed` or `confirmed`. The `is_test` filter is missing only in
   `lib/vendor-orders/query.ts`.
2. CSV gains Booth and Discount columns, appended at the end so existing imports
   keep working.
3. Overview says "No orders in this period" when the vendor has older orders.
4. Local empty states move to `EmptyState` (compact inside panels).

## S-D Help, labels and docs match the app

Files: `content/help/**`, `components/tour/tour-steps.ts`,
`settings/board-{timing,display}-section.tsx`, `booths/printing-section.tsx`
(copy only), `board-batch.tsx` label, landing `journey/story-board.tsx` and
`landing-boards.ts`, `app/faq/faq-content.ts`, `plan/page.tsx`,
`docs/OPS-RUNBOOK.md`, this document. No migration.

1. Button names in help, tour, tooltips and landing samples are exactly Start,
   Mark ready, Complete, Check payment, Bump to front. The batch button uses
   "Complete" too. "Start all N" and "Mark all N ready" stay.
2. Delete the two false lines (walk-ups take no discount codes; New service only
   for daily limits).
3. Getting started describes the current onboarding: the first booth is created
   paused with sample items, and the vendor lands on its QR page.
4. The auto-clear tooltip stops promising restore from History.
5. A help line says sold-out items are found under New order, then Manage stock.
6. FAQ drops the phone field. The plan page links to
   `MERQO_BASE_URL + "/dashboard"`. The runbook describes staging then main.

Done: help `labels[]` are checked against source (`help-content.test.ts`), and a
unit test asserts that user-readable text does not contain the retired labels.

## S-E Lost payment messages are repaired, paid orders are not cancelled

May be split: E1 is repair (points 1 and 2), E2 is the cron (points 3 and 4).
Files: `dashboard/order-sweep-actions.ts`, pay `payment-actions.ts`,
`lib/paykit/reconcile.ts`, new `api/cron/payment-check` route, migration (schema
set 0155) redefining `sweep_stale_orders` (latest definition in 0143).

1. Reconcile covers walk-ups too, and completed orders still pending or claimed
   within its existing age limit. Walk-ups and completed orders get their own
   lower-priority query and limit: every cash walk-up stays pending, so mixing
   them would starve new orders. Repairing a completed order updates payment
   only: no status move, no alert sound, no late label.
2. `payStep` calls `reconcileOrder`, then re-reads `order_number`, so a paid
   order is also started.
3. SQL keeps the 30-minute cancel of unpaid pay-first QR orders unless a
   service-written `qkit.job_heartbeats` row is under 15 minutes old, so applying
   the migration alone never leaves stock held. With a live heartbeat the cron
   route asks PayKit and cancels only on a definite "unpaid". Unknown or
   unreachable means leave it. `reconcileOrder`'s "unpaid" also covers a PayKit
   404 "Not found": do not cancel on not-found without deciding that on purpose.
   Rotate rows with a per-order recheck limit. No `payment_check_due_at` column.
   A hard cancel stays at 24 h (J) so stock is never held forever.
4. Trigger: `pg_cron` plus `pg_net`, with the URL and secret in Vault, set per
   environment by the owner. `docs/DEPLOY.md` says the plan is Hobby, whose
   Vercel Cron is daily and production only; verify in the Vercel docs before
   choosing otherwise.

Needs one new server-only secret, set by the owner.

## S-F Customer status page is lighter and its queue estimate is right

Files: `order/[boothId]/[orderNumber]/status-actions.ts`,
`order-status-poller.tsx`, `lib/daily-order-number.ts`, migration (schema set
0156).

1. The estimate ignores orders older than `STALE_ORDER_VIEW_HOURS`, like the TV.
2. One service-role-only RPC returns the status and the estimate's inputs; grant
   `service_role` explicitly and fall back if the RPC is missing. The estimate
   refreshes every 15 s (J), the status every 5 s. `use-polling.ts` already stops
   while the tab is hidden.
3. Daily numbering reads only the first order per service window: the lowest
   non-null `order_number` among rows created in the window.
4. Partial index `orders (booth_id, id) WHERE status NOT IN ('completed',
'cancelled')`.

Customers do not get realtime: Supabase Free allows 200 connections, and
anonymous private channels are unproven.

## S-G Ordering and stock holds go through the server only

Files: `app/o/[code]/{actions,hold-actions}.ts`, `o/[code]/page.tsx`
(`booth_availability`), migration for `place_order` and `hold_cart` (schema set
0154), `PUBLIC_RPCS`, `e2e/order-code.spec.ts`, `e2e/order-concurrency.spec.ts`
and about ten pgTAP files.

1. The actions call `place_order`, `hold_cart`, `booth_availability` and release
   through the service-role client, falling back to the session client on
   `42501`. `service_role` has no migration-granted EXECUTE on the 6-argument
   `place_order`, so the migration grants `service_role` first and then revokes
   `anon` and `authenticated`. Redefine `place_order` from 0151; `hold_cart`
   (0126) needs grants only.
2. Every attempt carrying a discount code is limited in the action, shared with
   `checkDiscountCode`: 10 per 10 min per booth and session, 60 per IP (J). A
   locked code shows the same message as a wrong one; ordering without a code
   still works.
3. The hold session comes from the server cookie, not the caller (today it is in
   `sessionStorage`, `cart-storage.ts`). Limits per IP stay loose, because an
   event shares one address.
4. `place_order` stores lines rebuilt from known keys, quantity as a number.
5. SQL returns `replayed: true` from both replay branches, and a replayed order
   does not alert the vendor or log `order_placed` twice.

Risk: the migration must not be applied to an environment before its code is
live there, or ordering stops. The PR and the migration header must say so.

## S-H Failures are visible to the admin

Split in two.

H1, no migration. Files: `lib/push/send.ts`, `o/[code]/notify.ts`,
`dashboard/order-action-helpers.ts`, `order-advance-actions.ts`,
`admin/admin-nav.tsx`.

1. Telegram, push and print failures write an ops event (`action_error`), at most
   one per booth, channel and hour (J), without personal data. `notifyVendor`
   needs a three-state result, since `false` also means "not connected".
2. "Move back" from completed restarts the ready timer and clears
   `auto_completed`.
3. The 390 px admin overflow is fixed with `overflow-x-auto` in the admin nav
   only. No `AdminShell`: the admin-portal work owns that.

H2, cron health (schema set 0157).

4. The admin schema page expects `qkit-sweep-stale-orders` and shows jobs whose
   last run failed or that have no recent success. Redefine `admin_schema_probe`
   (0145) with the new field optional. Purge `job_run_details` older than 7 days.

## S-I Kiosk and TV screens

Files: `order/[boothId]/pickup/*`, `order/[boothId]/display/queue-display.tsx`,
`collect-actions.ts`.

1. The kiosk shows the same number as the ticket (through
   `vendorFacingOrderNumber`), large, in a `LiveRegion`, and clears after 15 s
   (J).
2. After 3 failed refreshes (J) the TV shows an `Alert`, "Reconnecting. Orders
   may be out of date.", with the last update time; it clears on the next
   success.

## S-J New-order sound on every dashboard page

Files: `dashboard/layout.tsx`, `realtime-order-board.tsx`,
`use-new-order-alerts.ts`, `lib/order-alerts.ts`, `board-sound-chip.tsx` and the
layout tests.

A client provider in the layout owns the seen order ids, walk-up suppression,
sound unlock and badge for all of the vendor's booths, so an order never alerts
twice. It subscribes only when the board is not mounted; on the board page the
board feeds it through context, with no second board query. The first snapshot
away from the board is a silent baseline. Daily numbers are resolved, and there
is no `router.refresh` away from the board. It respects the current sound
settings. Away from the board a toast links to the board. Audio resumes on
visibility change and on the next tap.

## S-K Small fixes

- QR poster: white margin of 4 modules (`booth-qr-poster.tsx`).
- Settings uses `useLeaveGuard`.
- Sold-out items dim the image, not the text (`menu-item-card.tsx`).
- Reset and profile password map `same_password` to a clear message, in
  `lib/weak-password.ts`, also used by `profile-form.tsx`.
- Help search closes on an outside tap.
- A discount code with a past last day is refused.
- Booths and discounts empty states use `EmptyState`.

## Not built, owner decides

- Count unconfirmed cash walk-ups as Event Pass cups (changes billing).
- A "customer is here" signal for unverified payments, a sold-out shortcut on the
  board, and a public help guide.
- An `.env.example` entry that could not be checked.
- Onboarding name mismatch for vendors from another kit: first check the profile
  RPC in SQL.
