# completed

## Purpose

The vendor's order history: every order in every status, with server-side
filters and pagination, so a vendor can find an order and troubleshoot it. It
renders as the `?view=orders` tab of `/dashboard/insights`; the list route
`/dashboard/completed` only redirects there, while `[orderId]` stays here.

## Contents

- `page.tsx`: redirects `/dashboard/completed` (query kept) to
  `/dashboard/insights?view=orders` via `insights/redirect-target.ts`.
- `order-history.tsx`: `OrderHistory({ searchParams })` (server, rendered by the
  Insights page's orders view).
  Parses `searchParams` with `parseHistoryFilters` (`@/lib/vendor-orders`),
  reads the vendor's booths (`id, name, print_enabled`) and one page of orders
  via `buildHistoryQuery`, both through the RLS-scoped `createServerClient`.
  The plan's history floor (`sgtYesterdayStartIso()` for Free and Starter;
  none for Pro and a running Event Pass) is passed into the query, so a
  hand-edited URL cannot reach past it. A `limit(1)` probe below the floor sets
  the "Older orders are kept and show on Pro." note. A page past the end
  (PostgREST `PGRST103`) redirects to page 1 of the same filters on Insights. When
  `daily_order_number_reset` is on, today's rows show the same display number
  as the board, from `numberingStateForOwnBooths`.
- `history-filters.tsx`: `HistoryFilterForm`, a plain `GET` form to `/dashboard/insights` with a hidden `view=orders` (search, booth
  for multi-booth vendors, date range, from/to dates, status, payment, source).
  It works without client JS, reloads keep the filters, and submitting drops
  `page`, so every filter change returns to page 1.
- `history-table.tsx`: `HistoryTable` (semantic table inside a horizontal
  scroll wrapper; the order cell is a 44px link to `/dashboard/completed/<id>`;
  booth column for multi-booth only; print badge only when the booth has
  `print_enabled` or the order's `print_status` is not `not_required`) and
  `HistoryPagination` ("x-y of N", Previous/Next links keeping the filters).
- `order-history.dom.test.tsx`: RTL tests for `OrderHistory`: rows and badges, all statuses,
  multi-booth column, print badge rule, pagination and out-of-range redirect,
  URL values restored into the form, empty/no-match/error states, the plan
  window in the query, and the numbering baselines.

## Connectivity

Reached through the Insights nav link (`dashboard-nav.tsx` also highlights it on `completed/<id>`). Filtering, the query
builder and display helpers live in `src/lib/vendor-orders/`. `OrderStatusBadge`
comes from `@/components`. The per-order detail page is the `[orderId]` route.

## Parent

[dashboard](../README.md)
