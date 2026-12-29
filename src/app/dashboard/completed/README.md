# completed

## Purpose

The vendor's order history, shown as a bank-statement list: orders grouped by
business day (to 04:00 SGT), each day headed by what was received and what is
still pending, so a vendor can reconcile and find an order. It renders as the
`?view=orders` tab of `/dashboard/insights`; the list route `/dashboard/completed`
only redirects there, while `[orderId]` stays here.

## Contents

- `page.tsx`: redirects `/dashboard/completed` (query kept) to
  `/dashboard/insights?view=orders` via `insights/redirect-target.ts`.
- `order-history.tsx`: `OrderHistory({ searchParams })` (server, rendered by the
  Insights page's orders view). Parses `searchParams` with `parseHistoryFilters`,
  loads the statement, groups and paginates it (25 rows per page), and renders
  the back button, controls and list. The "Overview" `BackButton` shows only
  when the URL has `back=overview`.
- `statement-data.ts`: `loadStatement(filters)` (booths first, then the row read, the older-orders probe and numbering state in parallel) reads the vendor's booths and
  orders through the RLS-scoped `createServerClient`, applies the plan's history
  floor in the query (a `limit(1)` probe below it, under the same sales rule as the list, sets the "Older orders are
  kept and show on Pro." note), then runs the text search. When
  `daily_order_number_reset` is on, today's rows show the board's number from
  `numberingStateForOwnBooths`. Test orders are never listed. Abandoned
  checkouts (never paid, never numbered) are dropped by `REAL_ORDER_FILTER` in
  `src/lib/vendor-orders/real-orders.ts`, except that `OrderHistory` passes
  `listAbandoned`, which lists the cancelled ones under the Cancelled filter.
  While an Overview drill-down window is pinned (`back=overview` with `since` or
  `until`) they stay out, so the list matches the count tapped there; picking a
  date range lists them again. They add nothing to day totals.
- `statement/route.ts`: `GET /dashboard/completed/statement?<filters>` returns the
  per-order CSV for the same filters the list uses (same loader, so same RLS
  scope and plan floor), without the abandoned checkouts the Cancelled list
  shows. The Download statement button fetches it.
- `history-controls.tsx` (client): one wrapping toolbar row: `SearchField`
  (debounced, Enter searches at once), date range `Select`, booth `Select` for
  multi-booth vendors, the `DownloadButton`, and the chips as a value-mode
  `SegmentedControl` (full width under the row until 2xl). Changes go through
  `../insights/nav-pending` so the chip or select updates optimistically and
  the list dims instead of blanking. A pending search is cancelled and folded into any chip or select navigation, and the search box follows `filters.q` when it changes from outside (Back). An Overview drill-down shows its day or
  hour in the range control (`drilldownRangeLabel`) instead of "Custom dates".
  Chips replace status, payment and kind and return to page 1.
- `history-table.tsx`: `HistoryList` (day sections; the first day header carries
  a tap info hint that a day runs until 4am; each row is a 56px link to
  `/dashboard/completed/<id>` with number ("Order" when it has none), short items, time, method, a
  `StatusBadge` for payment state, and the S$ amount; cancelled rows are struck
  through) and `HistoryPagination` ("x-y of N", Previous/Next keeping filters).
- `order-history.dom.test.tsx`: RTL tests for `OrderHistory`: controls, rows and
  badges, day grouping and totals, pinned pending, cancelled rows, back button,
  kind and until in the query, item search, multi-booth, empty and error
  states, the plan window and the numbering baselines.

## Connectivity

Reached through the Insights nav link (`dashboard-nav.tsx` also highlights it on `completed/<id>`). Filtering, the query
builder and display helpers live in `src/lib/vendor-orders/`. `OrderStatusBadge`
comes from `@/components`. The per-order detail page is the `[orderId]` route.

## Parent

[dashboard](../README.md)
