# orders

## Purpose

Read-only admin order inspector for troubleshooting without the Supabase SQL editor.

## Contents

- `page.tsx` — `AdminOrdersPage`: `requireAdmin()`, validates searchParams (`q`, `booth`, `from`, `to`, `page`) with Zod, searches via the service client, newest first, 25 per page with Newer/Older links.
- `order-search-form.tsx` — plain GET form for the filters.
- `order-list.tsx` — result rows linking to `[id]` (each adds "customer sees #N" when the daily-reset number differs, batched per page), with empty, no-match and unsearchable-query states, plus a note when the booth-name search hit its 100 booth cap.
- `[id]/page.tsx` — gated by `requireAdmin()`; a malformed or unknown id gives `notFound()`.
- `[id]/order-detail.tsx` — header (adds "customer sees #N" when the daily-reset number differs), status timeline (each gap reads "(+N min)", the time since the previous event), payment (labelled as QKit's copy), print (warns when queued over 2 minutes, and links to printkit's `/dashboard/history` via `NEXT_PUBLIC_PRINTKIT_URL` when the order or booth prints), alerts, discount, items and ops events. Customer name and push endpoints are masked, and the customer access token is never loaded, so there is no link to the customer status page.
- `order-list.dom.test.tsx`, `[id]/order-detail.dom.test.tsx`, `page.access.test.ts` — component tests and the non-admin 404 check for the new routes.

## Connectivity

Logic lives in `@/lib/admin/order-inspector` and `order-inspector-queries`. Linked from the "Orders" tab in `admin-frame.tsx`, the stuck orders list on `/admin` and the ops events feed.

Both pages use the shared staff width (`ADMIN_MAIN` from `@merqo/ui`); on a wide screen the order detail's sections flow into two columns.

## Parent

[admin](../README.md)
