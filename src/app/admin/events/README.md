# events

## Purpose

Read-only admin feed of `qkit.ops_events` (webhook rejections and action errors, kept 30 days).

## Contents

- `page.tsx` — `AdminEventsPage`: `requireAdmin()`, validates `kind`, `vendor` and `window` (24h, 7d, 30d; default 7d), reads up to 200 rows with the service client.
- `events-filter-form.tsx` — plain GET form for the filters.
- `events-feed.tsx` — rows with vendor link, code and a link to `/admin/orders/[ref]` when the ref is a uuid; explicit empty state.
- `events-feed.dom.test.tsx` — empty state and row links.

## Connectivity

Logic lives in `@/lib/admin/ops-events-feed`; the loader is in `@/lib/admin/order-inspector-queries`. Reached from the "Events" tab in `admin-frame.tsx`.

The page uses the shared staff width (`ADMIN_MAIN` from `@merqo/ui`).

## Parent

[admin](../README.md)
