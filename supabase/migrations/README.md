# migrations

## Purpose

Append-only SQL history defining qkit tables, RLS policies, constrained RPCs,
triggers, indexes and Data API privileges. Apply migrations in filename order.
Correct an applied migration with a new migration rather than rewriting it.

## Contents

| Range         | Purpose                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `0000`–`0009` | Schema, vendor/booth/order foundations, admin identity, storage and numbering                                                   |
| `0010`–`0021` | Entitlements, pricing, stock, rate limiting, feedback and upgrade requests                                                      |
| `0022`–`0043` | Order timestamps, QR capabilities, server repricing, explicit grants, immutable columns and RLS performance                     |
| `0044`–`0068` | Per-order proof, schedule enforcement, feedback proof, preferences, social links, staff ordering and menu categories            |
| `0069`–`0084` | Shared-profile/feedback/support convergence, bot retirement, audit history, printing, booking references and legal-status cache |
| `0085`–`0094` | Free-payment handling, payment-first numbering, restricted server-assigned columns, proof-upload limits and daily cup caps      |
| `0095` onward | Forward security, concurrency and settings corrections described below                                                          |

Current ordering uses `place_order` for QR customers and `place_walkup_order`
for authenticated owners. Both reprice against stored menu choices; submitted
prices are informational. QR readers use the sanitized `get_booth_for_order`
projection. Anonymous/authenticated callers cannot directly insert orders.
Paid QR orders begin `pending` without a number; privileged payment handling
assigns a number. Print opt-in does not prove physical printer connectivity.

The latest forward corrections are:

- `0095_review_authorization_hardening.sql`: service-only order numbering and
  generic rate limiting, restricted vendor/booth INSERT columns, nested cost
  privacy, shared option validation, paid-order stock locking, bounded
  order-proof feedback and validated server-owned analytics. Missing optional
  shared metrics are skipped; installed integration errors still propagate.
- `0100_atomic_board_settings_patch.sql`: caller-scoped partial settings merge
  with strict keys, types and merged timing validation under a row lock.
- `0101_atomic_booth_creation_cap.sql`: owner-only statement triggers enforce
  the free booth cap across inserts and vendor reassignment. Sorted vendor
  locks and a fresh recount serialize competing writes; cap-enforced free
  writes require READ COMMITTED. Paid entitlements retain their existing rules.
- `0102_scoped_admin_membership.sql`: authenticated admin-membership checks are
  limited to the caller's subject, with privileged service lookups retained;
  anonymous and default PUBLIC execution are revoked.
- `0103_audit_truncate_privileges.sql`: service-role `TRUNCATE` is revoked on
  the existing audit trails while reads/appends and owner maintenance remain.

Column privileges and RLS work together. Revoking one column does not subtract
it from a table-level grant (`0042`); grant only editable columns. An omitted
UPDATE `WITH CHECK` uses the `USING` expression for new rows, so the explicit
checks in older migrations clarify policy intent rather than fixing an
implicit ownership-reassignment bypass.

## Connectivity

Apply through the Supabase CLI and the project's migration safety workflow.
Application deployment alone does not apply database permission corrections.
Keep [the TypeScript schema mirror](../../src/lib/types.ts) aligned with schema
changes; regenerate from a disposable database when available.

Shared deployments must apply the corresponding Merqo migrations before
profile/feedback/support backfills and their local-column/table retirement.
Existence guards allow isolated qkit development, but do not prove that a
shared production backfill ran or that deployment ordering was correct.
Qkit's retired bot requires vendors to authorize the shared Merqo bot; this
is a bot-authorization change, not evidence that private Telegram chat IDs
are numerically different between bots.

[Database regressions](../tests/README.md) exercise authorization, RPCs and
concurrency separately from mocked application tests. The current forward
fixtures have not been executed in this review because Docker Desktop's
Linux database engine is unavailable. [Seeds](../seed/README.md) are manual
fixtures with separate Paykit checkout prerequisites.

## Parent

[supabase](../README.md)

## Upstream ordering additions

- 0096_order_limit_and_cart_holds.sql adds per-order limits and anonymous basket holds. SQL placement enforces stock independently of holds; the current customer UI also blocks and trims baskets using held availability, so sustained anonymous holds remain an availability-abuse concern.
- 0097_scheduled_order_sweep.sql schedules stale-payment cancellation and ready-order completion when pg_cron is available; verify actual scheduling separately.
- 0098_order_sweep_indexes.sql indexes the in-flight orders used by that sweep.

The audit additions follow these deployed versions as 0100 through 0103. Local database and isolation-runner validation remain outstanding.

- 0104_booth_pickup_scan_enabled.sql moves self-checkout pickup from the vendor-wide `board_settings.pickup_scan_enabled` key to a per-booth `booths.pickup_scan_enabled` column, backfilled from each vendor's current value and granted to vendors. Apply it before deploying the app that reads it.
- 0106_booth_start_new_service.sql adds `booths.cap_reset_at` and the vendor-only `qkit.start_new_service(uuid)` RPC (SECURITY DEFINER, owner check on `auth.uid()`, stamps `now()`; no column grant to vendors). `qkit.booth_cups_today` and the `orders_daily_cup_cap` trigger count from the later of midnight SGT and `cap_reset_at`. Apply it before deploying the app that calls the RPC.
- 0105_order_push_subscriptions.sql adds `qkit.order_push_subscriptions` (service-role only: RLS on, no policies, no anon/authenticated grant) for the order-ready web push, plus a trigger that drops an order's rows when it is completed or cancelled. Apply it before deploying the app that writes it.
- 0108_ops_events.sql adds `qkit.ops_events` (service-role only: RLS on, no policies, SELECT/INSERT for `service_role`; kinds `webhook_rejected` and `action_error`; `ref`/`code` capped at 64 chars, no PII columns) and `qkit.purge_ops_events()`, scheduled daily as pg_cron job `qkit-ops-events-purge` (best-effort like 0097) to delete rows older than 30 days. Apply it before deploying the app; until then `vendor-activity` omits `incidents` and incident writes only log.
- 0111_order_limiter_hardening.sql lowers the `hold_cart` per-booth bucket from 600 to 180 a minute and makes `place_order` raise `ORDER_BUSY` on a payment-first booth with 30 or more unpaid orders inside the 30 minute payment window. Apply by hand, staging first, then production.
- 0110_booth_service_starts.sql adds `qkit.booth_service_starts` (one row per "Start new service": RLS on, vendors SELECT rows of their own booths, writes only through the RPC, `service_role` full) so every order's display number ranks from the latest restart at or before it, not only the latest one. `qkit.start_new_service(uuid)` keeps its signature and also logs the restart; existing `cap_reset_at` values are backfilled. Apply it before deploying the app; until then the app falls back to `booths.cap_reset_at`, so only the latest restart counts and earlier services rank from midnight.
- 0109_fk_indexes.sql indexes every foreign key column the Supabase advisor flagged as unindexed (`admin_audit.admin_id`, `feedback.vendor_id`, `order_status_events.actor`, `payments.license_id`, `purchase_requests.vendor_id`).
- 0112_vendor_entitlements.sql adds `qkit.vendor_entitlements`, qkit's cache of the entitlement Merqo pushes (tier `free | starter | qkit`, founder flag, stats window, Event Pass window, expiry, `issued_at`). Vendors read their own row; writes go through `qkit.apply_vendor_entitlement`, a service-role function whose `issued_at` guard makes a stale or replayed push a no-op atomically.
- 0113_entitlement_helpers.sql adds `vendor_effective_tier` and `vendor_pass_running` (the SQL home of the semantics `src/lib/plan.ts` mirrors) and redefines `vendor_entitled` to read the cache, so `booth_servable`, `can_create_booth` and the booth-cap trigger follow it.
- 0114_menu_caps.sql enforces the free-tier caps (6 menu items per booth, 3 option groups per item) with a trigger on `booths.menu_items`, so a direct write cannot bypass the app check.
- 0115_entitlements_backfill.sql seeds the cache from the retired local state: `vendors.plan = 'pro'` becomes a founder `qkit` row and the latest unexpired license becomes the Event Pass window. Any later Merqo push supersedes it. Backfilled rows carry issued_at = the epoch so any real merqo push, even one issued before the migration ran, supersedes the seed.
- 0116_drop_local_billing.sql drops `vendors.plan`, `licenses`, `pricing`, `purchase_requests`, `set_license_label` and `payments.license_id`. Apply 0112 to 0116 together, staging first, before deploying this release.
- 0118_order_idempotency_purge.sql adds `qkit.purge_order_idempotency_keys()`, scheduled daily as pg_cron job `qkit-order-idempotency-purge` (best-effort like 0108), which NULLs `orders.idempotency_key` on orders older than 24 hours and returns the count. It redefines `orders_freeze_columns` so that one non-NULL to NULL transition is allowed only while the transaction-local `qkit.retention_purge` flag is on; every other change to the key and all other frozen columns still raise `ORDER_IMMUTABLE_COLUMN`. No app dependency: apply before or after deploying.
- 0119_proof_storage_deletions.sql adds `qkit.proof_storage_deletions` (service-role only, RLS on, no policies) and an AFTER DELETE row trigger on `qkit.orders` that queues `payment-proofs/<payment_proof_path>` for removal, including on cascade deletes from booths, vendors and auth users. Postgres cannot delete Storage objects, so the app drains the queue with `drainProofDeletions()` (called after `deleteBooth`). Apply before deploying the app change.
- 0120_item_stock_service_window.sql redefines `qkit.booth_remaining_stock` to count an item's sold-out limit from orders in the same service window as the daily item limit (since SGT midnight or `booths.cap_reset_at`), so midnight and Start new service reset both. `booth_item_sold` and its triggers stay in place but no longer drive stock. No app dependency: apply before or after deploying.
- 0121_item_counts_toward_booth_limit.sql adds the optional `excludeFromBoothLimit` flag on `booths.menu_items[]` (absent means the item counts, so no backfill) through the helper `qkit.booth_limit_excluded_ids(uuid)`, and makes `booth_cups_today`, the `enforce_daily_cup_cap` trigger (existing and incoming lines), `booth_availability` and `hold_cart` skip flagged items. `max_items_per_order` and per-item stock still count them. Independent of 0120; apply before deploying the app that writes the flag.
- 0122_help_feedback.sql adds `qkit.help_feedback` (one "Was this helpful?" vote per vendor per help article, unique on `(vendor_id, article_slug)`; RLS lets a vendor select, insert and update only their own rows, admins select all, no delete policy, nothing for `anon`). Apply it before deploying the app; until then the widget stays hidden.
- 0123_vendor_showcase.sql adds the admin-only `vendors.showcase_on_landing` flag (not in any vendor UPDATE grant) and `qkit.get_showcase_vendors()`, an anon-callable SECURITY DEFINER read returning only `(name, logo_url)` of toggled vendors. Apply it before deploying the admin toggle.
- 0124_help_feedback_counts.sql adds `qkit.help_feedback_counts()` (SECURITY INVOKER, so help_feedback RLS still scopes the rows: admins count every vendor, a vendor only their own), returning helpful / not helpful counts per article for the admin help panel. Granted to `authenticated` and `service_role`, not `anon`. Apply it before deploying the app; until then the panel hides its feedback section.
- 0125_modifier_groups.sql adds `booths.modifier_groups` (reusable modifier group library, default `[]`) and backfills it through `qkit.backfill_modifier_groups()` (owner-only): groups identical across 2+ items become library entries and each copy gets `shared_id`. Inline content and ids are untouched; rerun is a no-op. Rollback SQL is in the file header. Apply before deploying the app.
- 0126_pricing_2027_gates.sql removes the Starter tier (starter rows become `qkit`, the tier CHECK admits `free | qkit`), relaxes the free menu-cap trigger so an over-cap menu can still be edited, renamed, toggled or shrunk (it only rejects growth past 6 items or 3 option groups per item), and adds `qkit.booth_pro_gates_active(booth)` (vendor_entitled for the booth's vendor) so the daily item limit, per-item sold-out limits and opening hours bind only an entitled vendor (`enforce_daily_cup_cap`, `booth_cups_left`, `booth_remaining_stock`, `hold_cart`, `place_order`, and `get_booth_for_order`, which returns no hours otherwise). Stored values stay and apply again on upgrade; manual pause (`is_active`) is unaffected.
- 0127_order_page_shows_sold_out_items.sql redefines `qkit.get_booth_for_order` to return unavailable (sold out) menu items with their `available` flag instead of dropping them, so the order page can grey them out. Cost fields stay stripped, and `place_order` / `place_walkup_order` still reject unavailable items. Apply before deploying the app; until the app ships, customers would see sold-out items as addable and be rejected on submit. It is built on 0126 (Pro-gated hours) and must apply after it.
- 0128_board_settings_show_unpaid_border.sql redefines `qkit.patch_board_settings` (built on 0100) so the boolean allowlist accepts `show_unpaid_border`, the vendor toggle for the blue unpaid-order border. Apply before deploying the app; until then saving the setting is rejected as an unknown key.
- 0133_board_settings_show_ready_column.sql redefines `qkit.patch_board_settings` (built on 0128) so the boolean allowlist accepts `show_ready_column`, the opt-in Ready column on the board. Apply before the vendor can save it; until then the board stays on two columns.
- 0129_discount_codes.sql adds `qkit.discount_codes` (vendor-owned percent or fixed codes with optional expiry and use cap; RLS lets a vendor read, update and delete only their rows, inserts are gated on a paid plan), `orders.discount_code` / `orders.discount_cents` (`total_cents` stays the amount actually charged), `qkit.can_create_discount_codes()`, a checkout preview function and `qkit.place_order` with a trailing `p_discount_code` argument that re-validates and redeems the code in the order transaction (conditional UPDATE, race-safe, total never below zero). Also adds `qkit.issue_reward_code(p_vendor, p_kind, p_value, p_expires_at, p_source_ref)`: SECURITY DEFINER, `search_path = ''`, EXECUTE for `service_role` only, mints a single-use `LK-` code; a repeated `p_source_ref` returns the existing code (unique `source_ref`). The checkout preview function is service-role only and answers every bad code with one generic error, so codes cannot be enumerated. A trigger on `orders` releases a code's use when an order moves to cancelled (`uses = greatest(uses - 1, 0)`, once per transition), and a zero subtotal applies no discount. Reward codes are hidden from the vendor code list. Apply before deploying the app.
- 0130_item_min_order_qty.sql adds the `orders_min_order_qty` BEFORE INSERT trigger (`qkit.enforce_min_order_qty`, SECURITY DEFINER, `search_path = ''`): a customer (`qr`) order is refused with `ORDER_BELOW_MIN` when it carries an item below that item's `minOrderQty` in `booths.menu_items` (lines of one item are summed; a non-number or a value under 2 is ignored; walk-up orders are exempt). No column is added, so existing menus are unchanged. Apply before deploying the app.
- 0131_order_ready_email.sql adds `qkit.order_ready_emails` (service-role only: RLS on, no policies, no anon/authenticated grant) holding the optional order-ready email address, kept off `qkit.orders` because that table is in the Realtime publication. A trigger deletes the row when the order is completed or cancelled. Apply it by hand before deploying the app that writes it.
- 0132_discount_release_by_id.sql adds `orders.discount_code_id` (FK to `discount_codes`, `ON DELETE SET NULL`), stores it from `qkit.place_order`, and makes `release_discount_use` release by id instead of code text, so a deleted-and-recreated code with the same text is not decremented by old cancelled orders. Existing orders are backfilled only where the text matches exactly one code of the booth's vendor. The owner applies it by hand after merging.
- 0134_booth_codes_free_item.sql adds `discount_codes.booth_id` (NULL = all of the vendor's booths, FK `ON DELETE CASCADE`) and `item_id`, a `free_item` kind (value NULL, booth and item required; percent and fixed keep their value rules and take no item), and `orders.discount_label` (for example `Free: Latte`). The vendor insert policy now also requires any `booth_id` to belong to the caller. `qkit.resolve_discount` gains `p_booth` and `p_lines` (booth mismatch is `DISCOUNT_INVALID`; a free item discounts the item's base price once, options excluded, and needs that item in the cart), `qkit.preview_discount` gains `p_lines`, `qkit.issue_reward_code` gains trailing `p_booth` and `p_item_id` (booth must belong to the vendor; the 5-argument call still works), and `qkit.place_order` passes the booth and priced lines and stores the label. Signatures and grants of `place_order` are unchanged. The owner applies it by hand after merging.
- 0135_board_settings_show_customer_name_on_display.sql redefines `qkit.patch_board_settings` (built on 0133) so the boolean allowlist accepts `show_customer_name_on_display`, the opt-in customer names on the Customer screen. Apply before deploying the app; until then saving that toggle is rejected as an unknown key.
- 0136_order_ready_notifications.sql adds `qkit.order_ready_notifications` (one row per Telegram order-ready message: sent, delivered and first-tap timestamps plus a tap count) with a vendor-own SELECT policy and service-role-only writes. Apply before deploying the app that writes it.
- 0137_drop_order_ready_emails.sql drops the 0131 `qkit.order_ready_emails` table, its `orders_drop_finished_ready_emails` trigger and `qkit.drop_finished_order_ready_emails()`: email is now a receipt sent at once, so no address is stored. Apply by hand only AFTER the app that stops writing to the table is deployed; the previous build still upserts into it.
- 0138_freeze_discount_code_id.sql redefines `qkit.orders_freeze_columns` (0118 verbatim) so `discount_code`, `discount_cents` and `discount_code_id` are frozen after placement; the non-NULL to NULL change of `discount_code_id` stays allowed because deleting a discount code nulls it through the FK `ON DELETE SET NULL`. Backward compatible with the current app. The owner applies it by hand after merging.
- 0139_walkup_discount_code.sql drops and recreates `qkit.place_walkup_order` with a trailing `p_discount_code text DEFAULT NULL`, validated and redeemed in the order's own transaction exactly like `place_order` (0134): `resolve_discount` (skipped on a zero subtotal), `discount_code`, `discount_cents`, `discount_code_id` and `discount_label` stored, the conditional `uses` update (`DISCOUNT_USED_UP` rolls the order back), total never below zero, and the 0132 cancel trigger releases the use. The `vendor_id = auth.uid()` check and the 0089 revoke from PUBLIC and grant to authenticated carry over. Apply after 0138 (PR #587). The owner applies it by hand after merging.
- 0140_queue_legacy_proof_files.sql queues every non-NULL `orders.payment_proof_path` into `qkit.proof_storage_deletions` (bucket `payment-proofs`, skipping paths already queued) and then NULLs `payment_proof_path` and `payment_proof_hash`, so the nightly drain deletes the objects. Idempotent: a re-run finds nothing to queue. Phase A of the legacy proof cleanup; a later migration drops the columns, bucket, queue and trigger once prod shows 0 bucket objects. The owner applies it by hand after merging.
- 0141_drop_legacy_proof_storage.sql drops the `orders_queue_proof_storage_deletion` trigger and `qkit.queue_proof_storage_deletion()`, `qkit.proof_storage_deletions`, the `orders_payment_proof_hash_idx` index, `orders.payment_proof_path` and `payment_proof_hash`, the `payment_proofs_vendor_select` storage policy, the `payment-proofs` bucket row and `qkit.payments`. Raises if the bucket still holds objects; if Supabase refuses the direct bucket delete it warns and the empty bucket is removed from the dashboard. Idempotent. Apply by hand on staging, then prod, after the app that no longer references these objects is deployed.
- 0142_auto_clear_skip_pickup_scan.sql redefines `qkit.sweep_stale_orders()` so the ready auto-clear skips booths with `pickup_scan_enabled`; the abandoned-payment block and the cron job are unchanged. Apply by hand on staging, then prod.
- 0143_order_cancel_reason.sql adds `orders.cancel_reason` (CHECK vendor, no_show, expired, unpaid; NULL for older rows) with a column UPDATE grant and a partial index for pending pay-at-counter QR orders, and redefines `qkit.sweep_stale_orders` (0142) to set `unpaid` on the abandoned branch and expire pending `not_required` QR orders past `board_settings.pending_expire_min` (default 30, null = off). Apply before deploying the app.
- 0144_board_settings_pending_expire.sql redefines `qkit.patch_board_settings` (built on 0135) so the numeric allowlist accepts `pending_expire_min` (integer 5 to 240, or null to turn expiry off). Apply before deploying the app; until then saving the "Cancel unaccepted orders after" field is rejected as an unknown key.
- 0145_admin_schema_probe.sql adds `qkit.admin_schema_probe()`, a read-only SECURITY DEFINER catalog snapshot (tables, columns, functions with anon/authenticated EXECUTE, enums, indexes, constraints, triggers, cron jobs) that only `service_role` can execute; /admin/schema compares it with the committed markers.
- 0146_revoke_helper_function_execute.sql revokes the default PUBLIC EXECUTE on qkit.booth_open and qkit.order_item_quantities (definer-only helpers) and leaves qkit.can_create_booth, qkit.gen_short_code and qkit.booth_remaining_stock executable by authenticated only. Applied by hand; clears the matching /admin/schema grant warnings.
- 0147_order_arrived_at.sql adds `orders.arrived_at` (timestamptz, NULL for older rows and for orders that never waited on an arrival check-in). `confirmArrival` sets it with the service-role client, and the board timer counts from it. Apply by hand on staging, then prod, before deploying the app: the board select now lists the column, so the board fails to load until it exists.
- 0148_vendor_card_theme.sql adds `vendors.card_theme` (text, default `clean`, check `clean|ticket|receipt`) and a column-scoped UPDATE grant for `authenticated`; the self-update policy is unchanged. The app gates Ticket and Receipt to qkit tier or a running Event Pass, and a lapsed vendor keeps the stored value. Apply by hand on staging, then prod, before deploying the app: the vendor read now selects the column.
- 0149_board_settings_more_sounds.sql redefines `qkit.patch_board_settings` (built on 0144) so the sound allowlist accepts `pager`, `queue_call` and `alarm`. Apply by hand on staging, then prod, before deploying the app: until then picking one of the new sounds fails to save.
- 0150_pro_gate_db_hardening.sql closes Free-limit gaps for direct writes: the new `booths_enforce_active_cap` trigger (`qkit.enforce_booth_active_cap`, same advisory lock as 0101) rejects activating a second booth (or moving an active booth to another vendor) for a vendor that is not entitled, and `qkit.enforce_menu_caps` now rejects any item whose option groups changed and still exceed 3 on Free, even under a legacy id (an item with untouched over-cap groups stays writable). `booths.modifier_groups` gets no cap: only inline copies in `menu_items` reach orders, and those are capped per item. The booth trigger also blocks the service role, so an admin cannot activate a second booth for a Free vendor.
- 0151_order_pay_code.sql adds `orders.pay_code` (four letters, no I or O; unique per booth per SGT day), redefines `qkit.orders_freeze_columns` (0138 plus `pay_code`) and `qkit.place_order` (0134 plus the code, set only when the order has no number yet, i.e. payment-first). It is the bank reference for payment-first PayNow QRs (`KTQD-18DEC`). Apply by hand, staging first, then prod, BEFORE merging or deploying the app: the app reads `pay_code` in History and order detail.
- 0152_orders_is_test.sql adds `orders.is_test` (default false) and redefines `qkit.place_walkup_order` (0139 plus `p_is_test`; the old signature is dropped, grants stay authenticated only), `qkit.booth_remaining_stock`, `qkit.booth_cups_today`, `qkit.enforce_daily_cup_cap`, `qkit.orders_stock_sync` and `qkit.vendor_cups_between` so test orders hold no stock, count toward no limit and are not billed. Apply by hand on staging before the app deploys.
- 0153_walkup_order_idempotency.sql redefines `qkit.place_walkup_order` (0152 plus `p_idempotency_key`; the old signature is dropped, grants stay authenticated only): a repeat of a key at the same booth returns the first order with `replayed: true` and its status, and stored lines are rebuilt from known keys with a numeric quantity. Apply by hand, staging first, then prod, AFTER the app code is live: until then the app gets PGRST202 and repeats the call without the key.
- 0154_server_only_ordering.sql makes `place_order`, `hold_cart` and `booth_availability` service-role only (grant `service_role`, revoke PUBLIC, `anon`, `authenticated`) and redefines `place_order` (0151 plus: stored lines rebuilt from known keys with a numeric quantity; `replayed` in the result, true from both replay branches). Apply by hand ONLY AFTER the app code that calls them with the service role is live in that environment, or ordering stops. Apply after 0152; it does not depend on 0153.
