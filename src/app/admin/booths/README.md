# booths

## Purpose

Read-only admin inspector for one booth: its full configuration plus automatic warnings for setups that have broken in production, so an admin does not have to read `booths` rows in the SQL editor.

## Contents

- `[id]/page.tsx` — `AdminBoothInspectorPage({ params: Promise<{ id }> })` async server component (`revalidate = 0`). Gated by `requireAdmin()` (404 for non-admins); the id is checked with `uuidSchema` and an unknown booth gives `notFound()`. Reads the booth, its vendor's sibling booths, the vendor's `board_settings`, `vendor_entitlements`, the latest order and today's order count (SGT) with the RLS-scoped client; the vendor's display name comes from the shared merqo profile via the service client, as on the vendor page. Shaping lives in `@/lib/admin/booth-inspector`; the page only renders the config checks at the top and then one card per section (identity, hours, menu, payment, ordering mode, board settings, printing, Telegram, entitlements, activity).
- `[id]/page.dom.test.tsx` — covers the 404 paths, the admin gate and the rendered sections and checks.

## Connectivity

- `src/lib/admin/booth-checks.ts` — `checkBooth(snapshot)`: the pure rule list, each rule justified from the code or migration that reads the setting (cited in its comment and its test name). Errors sort before warnings.
- `src/lib/admin/booth-inspector.ts` — `inspectBooth`, `checksForBooth`, `summarizeMenu`, `readBoardSettings`, `oldestActiveBoothId`: turns booth, board settings and entitlement into the snapshot and the display sections. The vendor page reuses `checksForBooth` for its per-booth badges.
- Telegram shows only the vendor's customer-alert switch: the vendor-side Telegram tables were dropped (migration 0077), so there is no connection state to check, and tokens or chat ids are never read.

The inspector uses the shared staff width (`ADMIN_MAIN` from `@merqo/ui`); on a wide screen its sections flow into two columns.

## Parent

[admin](../README.md)
