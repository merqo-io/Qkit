# tests

## Purpose

pgTAP database tests that guard the core authorization invariant of the whole
app: a vendor can never read or mutate another vendor's data, and the
customer-facing RPCs (`place_order`, `submit_feedback`, `get_booth_for_order`)
behave correctly under RLS and their own internal validation. This is
Postgres-policy testing, not user-flow testing — it runs in-database with
transaction isolation (fast, deterministic, no app/browser boot), which is
Supabase's official RLS-testing approach and is why it's a separate suite
from the Vitest/Playwright tests elsewhere in the repo.

## Contents

- `pricing-2027.test.sql` — `0126`: the starter tier is rejected, an over-cap free menu can be toggled, renamed and shrunk but not grown, and the daily limit, sold-out limits and opening hours are ignored on free but enforced on qkit tier and a running pass (`place_order`, walk-up), with manual pause still blocking.
- `booth-servable-parity.test.sql` — runs `qkit.booth_servable` over the shared `fixtures/booth-servable.json`; `src/lib/booth/servable-parity.test.ts` runs `servableBoothIds` over the same file and checks this file embeds an identical literal.
- `review-hardening.test.sql` — rolled-back regression fixtures for migration
  `0095`: plan and printer-id INSERT restrictions, service-only order numbering,
  daily-cap editing, nested menu-cost privacy, paid-order stock reservation,
  service-only rate limiting, feedback flood limits, option cardinality,
  validated analytics writes, optional shared metrics with preserved failures,
  and the service-role maintenance-banner grant. Uses `no_plan()` so each
  independently named assertion remains visible without a manual test count.
- `vendor-showcase.test.sql` — anon showcase RPC output (toggled vendors only, trimmed name, https-only logo, booth-name fallback) and the vendor write block on `showcase_on_landing` for `0123`.
- `board-settings-patch.test.sql` — partial preference merges, caller-only RLS,
  strict patch types, allowed keys and timing limits for `0096`.
- `booth-creation-cap.test.sql` and `booth-cap-isolation.test.sql` — free booth
  cap, multirow/reassignment paths, paid entitlement and isolation-mode rules
  for `0097`; `isolation/` holds separate concurrent-session schedules.
- `scoped-admin-membership.test.sql` — 20 caller-scope, effective privilege,
  missing-claim, service-role and RLS compatibility assertions for `0098`.
- `audit-truncate-privileges.test.sql` — 18 effective privilege and denied
  service-role truncation assertions for the append-only trails (`0099`).
- `print-callback-ordering.test.sql` — monotonic print-state callback behavior.
- `booth-start-new-service.test.sql` — `0106`: anon cannot reset, vendors cannot write `cap_reset_at` directly, another vendor's reset is refused, the owner's reset zeroes `booth_cups_today`/`booth_cups_left` and lets the trigger take a full limit again, cancelled orders stay out, and a reset older than midnight falls back to midnight.
- `ops-events.test.sql` — `0108`: table exists, RLS on, anon/authenticated cannot select or insert, service_role can, the kind check rejects `other` and kinds qkit does not write, a 65-char ref is rejected, and the purge deletes a 31-day-old row while keeping a 29-day-old one.
- `retention-purges.test.sql` — `0118`: anon/authenticated cannot run the idempotency purge, the purge clears keys older than 24 hours, keeps newer ones and returns the count, and the freeze trigger still blocks direct clearing, changing the key and the other frozen columns even with the purge flag on.
- `order-push-subscriptions.test.sql` — `0105`: no anon/authenticated privilege on push subscriptions, RLS on, and the trigger that drops a completed or cancelled order's rows.
- `order-ready-notifications.test.sql` � `0136`: a vendor reads only their own Telegram ready-alert rows, cannot insert, update or delete them, and anon cannot read.
- `order-ready-emails-dropped.test.sql` — `0137`: the ready-email table, its cleanup function and its trigger on `orders` are gone.
- `entitlements.test.sql`, `0112`-`0114`: service-role-only `apply_vendor_entitlement`, last-writer-wins by `issued_at` (stale and replayed pushes are no-ops), contract checks, `vendor_effective_tier`/`vendor_pass_running`/`vendor_entitled`/`vendor_has_free_caps` for free, lapsed, running-pass and future-pass vendors, and the free-tier 6-item / 3-option-group menu caps.
- `item-counts-toward-booth-limit.test.sql` — `0121`: flagged items are left out of `booth_cups_today`, the daily cap trigger and `booth_availability`, an order of only flagged items is accepted at a full cap, unflagged items still hit the cap, and `hold_cart` does not charge flagged items to the booth total.
- `item-min-order-qty.test.sql` — `0130`: a customer order below an item's `minOrderQty` is refused, at the minimum is accepted, option lines of one item sum, invalid minimums are ignored and walk-up orders are exempt.
- `modifier-groups.test.sql` — `0125`: the backfill promotes a group repeated identically on 2+ items into `booths.modifier_groups` and links each copy with `shared_id`, leaves single-item and differing groups alone, never changes inline content or ids, is idempotent, `place_order` still prices a linked choice, and another vendor cannot read or update the column.
- `drop-legacy-proof-storage.test.sql` — `0141` the proof columns, hash index, deletion queue, trigger, payments ledger and bucket policy no longer exist.
- `db-hygiene.test.sql` — `0109` foreign key indexes, RLS on every table, and no anon/authenticated access to `rate_limits` or `booth_item_sold`.
- `item-stock-window.test.sql` — `0120`: a per-item Sold-out limit counts only the current service window (orders before midnight or before Start new service and cancelled orders do not count), Start new service restores full stock, and `place_order` still refuses a limit reached inside the window with `ORDER_SOLD_OUT`.
- `sold-out-item-order.test.sql` — `0127`: the order page payload keeps an unavailable item (flagged `available=false`, cost stripped) while `place_order` still refuses it with `ORDER_ITEM_UNAVAILABLE`.
- `pro-gate-db-hardening.test.sql` — `0150`: a downgraded free vendor cannot activate a second booth or be handed an active one, cannot rewrite the groups of an over-cap item or relink a 4th library group, can still rename it, trim it to 3 and pause or resume the one booth, while a qkit vendor can run two booths and keep many groups.
- `pay-code.test.sql` — `0151`: `place_order` gives a payment-first order a four-letter pay code (no I or O), numbered orders get none, and the code is frozen after placement, restricted to the alphabet and unique per booth per SGT day.
- `order-limiter-hardening.test.sql` — `0111`: a payment-first booth accepts the 30th open unpaid order and refuses the 31st with `ORDER_BUSY`, an idempotent replay still returns at the cap, counter booths, orders older than 30 minutes and cancelled orders do not count, the basket-hold bucket stores holds through 180 calls a minute and drops the 181st, and `place_order`/`hold_cart` grants, `SECURITY DEFINER` and `search_path`.

These new regression fixtures are prepared but have not been executed in this
review: Docker Desktop's Linux database engine is unavailable.

- `rls.test.sql` — a single pgTAP file (`plan(209)`, run inside one rolled-back
  transaction with inline fixed-UUID fixtures — no shared state, no cleanup).
  What it actually asserts, by section:
  - `0157`: the probe adds only `cron_health`, reports `qkit-` jobs only with no
    command or return message, survives an unreadable heartbeat and a failed or
    cancelled history read, and stays
    service-role only; the run history purge is scheduled, is not executable by
    PUBLIC, `anon`, `authenticated` or `service_role`, and removes only `qkit-`
    runs older than 7 days, keeping each job's newest run and newest success. A database without pg_cron is not covered.
  - `0156`: `anon` and `authenticated` cannot execute
    `customer_order_status` or `booth_first_order_numbers`; a wrong token
    returns null; unpaid pay-first, finished and older-than-cutoff orders are
    left out of the queue; no customer, item or token fields come back; first
    numbers per restart window compare numerically, only for the asked booths,
    with both window edges pinned; both functions accept the argument names the
    app sends;
    `orders_booth_open_idx` exists.
  - `0155`: with no `payment-check` heartbeat the sweep cancels an unpaid
    order at 30 minutes; a live one keeps it until 24 hours; a 16 minute old
    one does not. `request_payment_check` does nothing without its Vault
    entries, queues the bearer request with them and is scheduled, and
    `anon`, `authenticated` and `service_role` cannot run it; `anon` and
    `authenticated` cannot read or write `job_heartbeats`.
  - RLS is enabled on `vendors`, `booths`, `orders`, `feedback`,
    `vendor_entitlements`. `legal_check_state` (migration `0084`,
    the legal-acceptance TTL cache) has RLS on, zero policies, and neither
    `anon` nor `authenticated` can SELECT it directly — a service-role-only
    table, same shape as `rate_limits`/`booth_item_sold`. (`support_messages`
    was dropped in
    migration `0073` — fully superseded by the shared
    `merqo.support_messages` table; `vendor_telegram`/`telegram_link_tokens`
    were added in migration `0076` and dropped again in `0077`, Phase A2's
    retirement of qkit's own Telegram bot — see `../migrations/README.md`.)
  - `qkit.order_item_quantities` pools and clamps quantities per menu item
    (negative lines clamp to 0; net-zero items are dropped) — the shared
    helper behind the stock-race fix (migration `0034`).
  - `qkit.vendor_entitled`/`can_create_booth` honor `valid_from` (a
    future-dated pass does not count yet) — migration `0038`'s fix.
  - `qkit.booth_open` correctly gates null/daily/weekly windows, including the
    overnight-carry fix from migration `0046` (a Fri 22:00-02:00 shift stays
    open into Saturday).
  - **As vendor A** (`authenticated` role, JWT `sub` set): reads its own
    booth/order but not vendor B's; cannot UPDATE B's order; can confirm
    payment on its own order but not B's; the column-freeze trigger blocks
    changing `total_cents`/`items`/`booth_id`/`access_token` on an existing
    order (`ORDER_IMMUTABLE_COLUMN`) while status/`ready_at` remain writable;
    the `orders_vendor_update` policy carries a `WITH CHECK`.
  - **Authenticated-role lockdown** (migration `0033`): a logged-in
    non-owner cannot read another vendor's servable booth, cannot INSERT
    into `orders` or `feedback` directly, and cannot EXECUTE
    `next_order_number` — closing paths that were closed for `anon` but not
    yet for any authenticated attacker.
  - A vendor cannot write its own entitlement (`INSERT` into
    `vendor_entitlements` fails) while a legitimate self-edit (`tours_seen`)
    still works; booth re-pointing to another vendor is blocked by
    `WITH CHECK`; feedback and entitlement RLS scope each vendor to its own
    rows and block writing as another vendor.
  - **As anon** (no `auth.uid()`): cannot SELECT `booths` directly (the only
    public read is `get_booth_for_order`), cannot confirm payment on
    any order, and cannot INSERT analytics `events` directly. The validated
    server action now owns that write boundary, with application tests
    preserving anonymous event logging through it.
  - The full `place_order` order path: direct INSERT into `orders` is closed;
    `get_booth_for_order` strips `cost_cents` and never exposes `short_code`;
    a valid cart succeeds and inserts exactly one row; an idempotent replay
    with the same key returns the same `order_number` without a second
    insert; an unknown short code raises `ORDER_EXPIRED`; an over-cap single
    line and two separate lines of the same capped item that sum over the
    cap both raise `ORDER_SOLD_OUT`; a negative-quantity line can't mask an
    oversell; item name/cost are always re-derived from the stored menu
    (never trusting the client); an all-zero-quantity cart is rejected
    (`ORDER_INVALID`); an unknown customization option is rejected; a
    non-servable booth raises `ORDER_UNSERVABLE`; an item with no price set
    stores no `price_cents` key at all (not `0`) and totals the order at
    `0` (migration `0055`); a priced customization choice sums its delta into
    the authoritative total, and a `price_delta_cents` forged into a
    submitted option is ignored — only the stored menu's own delta is ever
    trusted (migration `0056`).
  - `submit_feedback`: a customer review bound to a real order's
    `(booth_id, order_number, access_token)` succeeds; a mismatched token is
    rejected (`FEEDBACK_UNAUTHORIZED`) — the migration `0048` review-bombing
    fix.
  - Cross-kit customer identity (migration `0075`): a real (not just stubbed-
    safe) `merqo` schema/`merqo.customers` table/`merqo.upsert_customer`
    function are created inside this same rolled-back transaction — matching
    merqo migration `0018`'s shape exactly — so the suite can prove both
    halves of the "genuinely optional" claim directly, not just that the
    guarded call doesn't crash: a `place_order`/`place_walkup_order` call
    with `p_customer_phone` set upserts exactly one row into
    `merqo.customers` (name included); a call with it omitted leaves that
    table completely untouched.
  - A $0 order never expects payment even at a paynow-configured booth
    (migration `0085`). A QR order lands `'pending'` by default (no printer
    connected) and auto-starts into `'preparing'` once `print_enabled` is on
    (migration `0086`).
  - Payment-first order numbering (migration `0087`): a payment-required
    order gets no `order_number` and lands `'pending'` even at a booth that
    would otherwise auto-start (printer connected, no arrival-confirm gate);
    `qkit.assign_order_number` is idempotent, returning the same number on a
    retried call for the same order; the loosened freeze trigger still
    blocks changing an already-assigned `order_number` to a different value
    or erasing it back to `NULL` (`ORDER_IMMUTABLE_COLUMN`) — only the
    one-time `NULL` → assigned transition is permitted.

## Connectivity

Run via `supabase test db` (the Supabase CLI's pgTAP runner) against a
database with `supabase/migrations/` already applied. Referenced directly
from the root `AGENTS.md` ("RLS isolation: `supabase/tests/rls.test.sql` via
`supabase test db`") as the authoritative check on the RLS policies defined in
`../migrations/`. Independent of the Next.js app and the Vitest/Playwright
suites — it tests the database layer in isolation.

It also covers the non-RLS database rules that app code cannot be trusted to
enforce, currently the `orders_daily_cup_cap` trigger from `0094`: an order
within the cap, one that would cross it, one that exactly fills it, cups
counted rather than orders, a cancelled order releasing its cups, and a booth
with no cap staying unlimited.

## Parent

[supabase](../README.md)

- Board settings gain `show_unpaid_border` (default true, migration 0128): blue border on open unpaid order cards, toggled in dashboard settings.

- `discount-codes.test.sql` covers discount code RLS, paid-plan gating, `place_order` redemption (percent, fixed, cap, expiry, floor at zero, free cart), the service-role-only generic-error preview, the use release on cancel and `issue_reward_code` (anon and authenticated denied, same `source_ref` returns one code and one row).
- `freeze-discount-code-id.test.sql` — `0138`: discount_code, discount_cents and discount_code_id cannot be changed on an order, cancelling still releases a use on the order's own code, repointing or setting a NULL id is blocked, clearing it (code deletion) is allowed.
- `walkup-discount-code.test.sql` — `0139`: one `place_walkup_order` signature, anon cannot execute it, a valid code is redeemed with the right total, an unknown, used-up or another vendor's code raises, a zero subtotal or blank code applies no discount, and cancelling the order releases the use.
- `orders-is-test.test.sql` — `0152`: `is_test` defaults false, only the owner of a booth can place a test order, anon cannot call `place_walkup_order`, `place_order` cannot set the flag, and test orders hold no stock, no daily item limit and no billed cups while real orders still do.
- `walkup-idempotency.test.sql` — `0153`: a repeated key at a booth returns the first order with no second row, stock, discount use or number; the same key at another booth, or no key, places a new order; another vendor is refused; a repeat of a cancelled order reports it; stored lines keep known keys only, with a numeric quantity.
- `server-only-ordering.test.sql` — `0154`: `anon` and `authenticated` cannot execute `place_order`, `hold_cart` or `booth_availability` and `service_role` can; stored lines keep known keys only, with a numeric quantity; both replay branches (a repeated key, and a lost insert race) return `replayed: true`; `rate_limit_reached` below, at and over the limit and in an expired window, service-role only.
- `order-events.test.sql` — `0158`: the `order_completed` and `order_uncompleted` kit events (payload, id-less and unreadable items, undo and redo, insert behaviour, a missing or failing `merqo.emit_metric`, no client EXECUTE).
