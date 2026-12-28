# db-types

## Purpose

The hand-written `Database["qkit"]` shape, split by table group so no single file grows past reading size. `src/lib/types.ts` composes these pieces back into `Database`; call sites keep importing from `@/lib/types`.

## Contents

- `account-tables.ts` — `AccountTables`: Row/Insert/Update shapes for `vendors`, `admins`, `admin_audit`, `events`, `vendor_entitlements`, `platform_settings`, `legal_check_state`, `feedback` and `help_feedback`.
- `order-tables.ts` — `OrderTables`: Row/Insert/Update shapes for `booths`, `orders`, `booth_item_sold`, `order_status_events`, `order_push_subscriptions`, `booth_service_starts`, `ops_events`, `cart_holds`, `job_heartbeats`, `rate_limits` and `order_ready_notifications`.
- `functions.ts` — `DbFunctions`: Args/Returns shapes for the QKit schema's Postgres functions (`is_admin`, `place_order`, `place_walkup_order`, `start_new_service`, `rate_limit_reached`, `customer_order_status`, `booth_first_order_numbers`, the stock and entitlement helpers and the purge and sweep jobs).
- `generated.ts` � raw `supabase gen types` output from the migrated schema, produced by `pnpm db:types:gen` or the `db-types-generated` CI artifact. Never hand-edit; prettier and eslint skip it.
- `schema-compat.ts` � type-only check that the hand types above agree with `generated.ts`; a drift fails `tsc` and names the table, column or function.

## Conventions

- Edit these files in the same change as the migration under `supabase/migrations/`; the two must not drift. After a migration, refresh `generated.ts` (see `docs/TESTING.md`, DB types drift check) and fix whatever `schema-compat.ts` reports.
- Import domain unions (`OrderStatus`, `PaymentKind`, `Tier`, `Json`) from `@/lib/types` and `@/lib/plan` rather than redeclaring them.
- No barrel `index.ts`; import each file by its path.

## Parent

[lib](../README.md)

`account-tables.ts` and `order-tables.ts` carry `discount_codes` and the `orders.discount_code` / `discount_cents` columns; `functions.ts` the discount RPCs.

`orders.arrived_at` (migration 0147) is optional on the hand-written Row so existing fixtures stay valid; `schema-compat.ts` lists the deviation.

`vendors.card_theme` (migration 0148, `clean | ticket | receipt`) is typed as `CardTheme` in `account-tables.ts` and as `string` in `generated.ts`.

`booths.arrival_confirm_method` is optional on the hand Row type: the column is absent until migration 0159 is applied.
