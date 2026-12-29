# vendor-orders

## Purpose

Pure helpers behind the vendor Order History page (`/dashboard/completed`):
parsing the URL filters, building the one RLS-scoped Supabase query, and
grouping rows into the day-by-day statement and its CSV.

## Contents

- `filters.ts`: `parseHistoryFilters(searchParams)` Zod-parses booth uuid, range
  (`today`/`7d`/`30d`/`all`), `from`/`to` dates, exact `since` (inclusive) and
  `until` (exclusive) instants, `kind` (`paynow`/`pointer`/`none`, where `none`
  is `payment_method_kind IS NULL`), status, payment, source, search `q`
  (trimmed, leading `#` dropped, capped at 60 chars), `page`, and the Overview
  hand-off `back=overview` plus `day`. An invalid value falls back to its
  default instead of throwing. `historyWindow` turns these into `created_at`
  bounds in SGT: `since`/`until` win over `from`/`to`, which win over the range
  preset; `to` includes its whole day. `historySearchParams` builds a query
  string without defaults. `STATEMENT_CHIPS`, `chipOf` and `chipOverrides`
  map the History chips (All, PayNow, Not paid online, To check, Cancelled) to
  and from kind, payment and status. `overviewBackHref` is the Overview link
  the back button uses.
- `query.ts`: `buildStatementQuery(supabase, { boothIds, filters, windowFloorIso })`
  applies the filters to one `STATEMENT_CHUNK` (1000, PostgREST's response cap) of `orders`, newest first; `readStatementRows` reads the first chunk, then the remaining chunks in parallel, up to `STATEMENT_ROW_LIMIT` and reports `truncated`. `windowFloorIso` is the plan's history floor and
  is applied in the query. A booth filter outside the vendor's own booths is
  ignored. Search text is not part of the query.
- `real-orders.ts`: `REAL_ORDER_FILTER`, the PostgREST `or` group that drops
  checkouts never claimed and never numbered. Every History, CSV, Insights and
  stats read applies it beside `is_test = false`, so their totals agree. A
  second `or` group on the same query is ANDed with it. The one exception is the
  on-screen History list and its older-orders probe when
  `listsAbandonedOrders(filters)` is true (the Cancelled filter, unless an
  Overview drill-down window is still pinned: `back=overview` with `since` or
  `until`): those checkouts are listed there and add nothing to any
  money figure. `buildStatementQuery` skips the filter only when passed
  `includeAbandoned`.
- `statement.ts`: pure statement logic. `groupByBusinessDay` (days run to 04:00
  SGT; unpaid and to-check orders pinned first; received and pending totals),
  `paginateDays` (a split day keeps whole-day totals), `matchesStatementSearch` (also a bank reference such as `007-18DEC`, see `@/lib/payment-reference`; a payment-first order's four-letter `pay_code` matches too, alone or with the date)
  (shown number, customer, item names, amount) and `statementCsv` (one line per
  order, SGT time, formula-safe cells; new columns go at the end so existing
  spreadsheet imports keep working, currently Booth and Discount).
- `display.ts`: payment/print labels, `itemsSummary`, `shortItems`, `shownOrderNumber`
  (the board's display number for today's orders).
- `drilldown.ts`: `ordersDrilldownHref` (Insights Orders URL for a stats window, booth and optional `active`/`paid`/status filters; the window is an exact `since` instant plus a `from` date for the picker, and optional exact-exclusive `until`, payment `kind` (`paynow`/`pointer`/`none`) and `back=overview` so History offers a way back to the Overview), `requestTimeMs` and `insightsTabHref` (tab links that keep booth and window), plus `sgtDateOf`. Tested in `drilldown.test.ts`; `drilldown-parity.test.ts` checks that each linked tile's number equals the list the link opens (via `matchesHistoryFilters` in `filters.ts`, the predicate form of the query's status, payment and window conditions).
- `order-detail.ts`: single-order read for `completed/[orderId]` (Zod uuid id, column list without secrets, item parsing, status timeline, SGT formatting, `formatElapsed` for step gaps, printkit history link, history-window check).
- `*.test.ts`: unit tests for parsing, windows and query construction.

## Limits

Search runs in the app after the read, because it matches item names and the
display number, neither of which is a column. The read is therefore capped at
`STATEMENT_ROW_LIMIT` rows; the list says so when the cap is hit and the
vendor narrows the date range. When the cap is hit, the oldest (cut) business day is left out so no shown day total is understated (`dropPartialOldestDay`). Range presets start at the 04:00 SGT business-day start. Day totals and the CSV cover every row read,
not just the page on screen.

## Connectivity

Used by `src/app/dashboard/completed/`. Reads orders only through
`createServerClient`, so RLS decides what a vendor sees.

## Parent

[lib](../README.md)
