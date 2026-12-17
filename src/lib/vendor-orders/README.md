# vendor-orders

## Purpose

Pure helpers behind the vendor Order History page (`/dashboard/completed`):
parsing the URL filters, building the one RLS-scoped Supabase query, and
presenting rows.

## Contents

- `filters.ts`: `parseHistoryFilters(searchParams)` Zod-parses booth uuid, range
  (`today`/`7d`/`30d`/`all`), `from`/`to` dates, status, payment, source,
  search `q` (trimmed, leading `#` dropped, capped at 60 chars) and `page`. An
  invalid value falls back to its default instead of throwing. `historyWindow`
  turns the range or the custom dates into `created_at` bounds in SGT (custom
  dates win; `to` includes its whole day). `historySearchParams` builds a
  query string without defaults.
- `query.ts`: `buildHistoryQuery(supabase, { boothIds, filters, windowFloorIso })`
  applies the filters to `orders` (count `exact`, newest first, 25 per page via
  `range`). `windowFloorIso` is the plan's history floor and is applied in the
  query. A booth filter outside the vendor's own booths is ignored. `escapeLike`
  and `searchOrFilter` escape `%`, `_` and `\` and quote the value for
  PostgREST `or()`.
- `display.ts`: payment/print labels, `itemsSummary`, `shownOrderNumber`
  (the board's display number for today's orders).
- `drilldown.ts`: `ordersDrilldownHref` (Insights Orders URL for a stats window, booth and optional `active`/`paid`/status filters; the window is an exact `since` instant plus a `from` date for the picker, and optional exact-exclusive `until`, payment `kind` (`paynow`/`pointer`/`none`) and `back=overview` so History offers a way back to the Overview), `requestTimeMs` and `insightsTabHref` (tab links that keep booth and window), plus `sgtDateOf`. Tested in `drilldown.test.ts`; `drilldown-parity.test.ts` checks that each linked tile's number equals the list the link opens (via `matchesHistoryFilters` in `filters.ts`, the predicate form of the query's status, payment and window conditions).
- `order-detail.ts`: single-order read for `completed/[orderId]` (Zod uuid id, column list without secrets, item parsing, status timeline, SGT formatting, `formatElapsed` for step gaps, printkit history link, history-window check).
- `*.test.ts`: unit tests for parsing, windows and query construction.

## Limits

Search matches `customer_name` and the stored `order_number` (for example
`0042`). The daily display number ("003") is computed from baselines and is not
a column, so searching it finds nothing unless it equals the stored number.
When the vendor has daily numbering on, the search box asks for a customer
name only. `*` is turned into the `_` wildcard because PostgREST has no escape
for it.

## Connectivity

Used by `src/app/dashboard/completed/`. Reads orders only through
`createServerClient`, so RLS decides what a vendor sees.

## Parent

[lib](../README.md)
