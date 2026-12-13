# stats

## Purpose

Vendor-facing sales analytics: revenue/orders/AOV, trend, margin, busy-hours,
top items, service speed, and customer reviews, gated by the entitlement
(today and yesterday by Singapore date unless the cached stats window is 90d; a vendor on an Event Pass alone
gets every range but nothing from before the pass started).

The live review list keeps its explicit 500-row recent limit.

## Contents

- `busy-heatmap.tsx` — `BusyHeatmap({ summary })`: a pure-CSS 7×24 day×hour
  grid coloured by order volume (opacity scaled to the max cell), with a
  computed "Peak <day> <hour>" caption; no chart library.
- `chart-format.ts` — shared formatting helpers: `RANGE_LABEL` (chart eyebrow
  text per range key), `rangeCaption(range)` (KPI-strip caption, e.g.
  `"24h"` → `"today and yesterday"`, `"event"` → `"this event"`), `hourLabel(h, {long})`
  (`"9a"`/`"9am"`), `fmtWait(seconds)` (compact `"4.2m"`/`"45s"` for axes),
  `waitClock(seconds)` (readable `"4m 12s"` for KPI cards); revenue axis ticks use `formatMoneyCompact` from `@merqo/ui`.
- `chart-format.test.ts` — unit tests for `hourLabel` and `fmtWait` edge
  cases (midnight/noon, sub-minute vs. minute+ rounding).
- `export-button.tsx` — `ExportButton({ summary, range, boothId })`: builds a
  `SalesSummaryV1` via `@/lib/sales-summary` and downloads it with the shared
  `downloadCsv` (UTF-8 BOM) as
  named `qkit-sales-<range>.csv`. The items table lists every item in
  `summary.topItems` (capped at 50 by `computeStats`, not the v1 top 10) plus a
  `Total items`
  row from the uncapped `summary.itemTotals`.
- `tile-layout.ts` — `WIDE_ON_PHONE`: the class that gives a tile the whole
  row on a phone. The strip is two tiles across there, about 118px of text
  each, which cut the revenue figure ("$1,804.…") and the best seller's name
  short. Revenue and Best seller take it via each tile's `wide` prop. A plain
  module because one tile file is a Client Component: a Server Component
  importing a string from it would get a client reference, not the string.
- `kpi-row.tsx` — `StatTile` (QKit's bordered/fade-rise card shell wrapping
  `@merqo/ui`'s shared `StatTile card` content — label + delta pill + mono value
  - caption) and `KpiRow({ summary, deltas, pro, rangeLabel,
allTime })`: renders Revenue/Orders (as `StatBreakdownTile`s with a
    per-item hover/tap breakdown) + Avg order, and (trends only) Fulfilled
    (completed/decided with a cancelled-count tooltip; the caption and tooltip
    also name how many cancellations were not collected or expired, from
    `orders.cancel_reason` via `fetchOrders` and `computeStats`'s `noShowCount`/`expiredCount`) and Refunds.
- `margin-table.tsx`, `MarginTable({ summary })` (trends; the Item column wraps,
  so a long name no longer pushes Profit and Margin off a phone screen
  behind a sideways scroll): ranks
  `summary.topItems` by `profit_cents` (only where `cost_cents > 0`), shown
  only when the vendor has entered at least one item cost; renders via
  `@merqo/ui`'s shared `DataTable`. `"use client"` — its `columns`
  (`cell`/`getRowKey` functions) can't cross the server→client boundary into
  `DataTable`, which is a Client Component with callback props defined on the client side.
- `options-breakdown.tsx` — `OptionsBreakdown({ options })`: wraps labels to show the full customization choice in a horizontal bar
  list of the most-picked customization choices (e.g. "Iced", "Less sugar"),
  hidden when no item has options.
- `page.tsx` — redirects `/dashboard/stats` (query kept) to the Insights
  overview via `insights/redirect-target.ts`.
- `stats-overview.tsx` — `StatsOverview({ range, booth })` (server, rendered by
  the Insights page's overview view): resolves the
  vendor's booths, clamps the requested `range` to the
  entitlement's `statsRanges`, fetches range/prior-range orders + reviews +
  all-time totals in parallel via `queries.ts`, computes `StatsSummary`
  (`@/lib/stats`) and period deltas, and renders
  `StatsControls`/`StatsView`/`ReviewsCard`.
- `stats-overview.dom.test.tsx` — RTL tests for `StatsOverview`: booth cap,
  plan range clamp, foreign-booth filter, Pro period comparison.
- `queries.ts` — Supabase read helpers: `fetchOrders` (windowed order rows,
  parsed items), `fetchAllTimeTotals` (lifetime order count + revenue,
  non-cancelled, unfiltered by range/booth), `fetchReviewRows` (up to 500
  customer reviews for the vendor's booths), `fetchEventReviewRows` (reviews
  for orders placed within an event window, keyed by order date not review
  date).
- `telegram-ready.ts` — `fetchTelegramReadyRows` (30 days of the vendor's
  `order_ready_notifications` rows, empty on a read failure) and
  `summarizeTelegramReady` (sent, delivered, tapped, tap rate for 7 and 30 days).
- `telegram-ready-card.tsx` — `TelegramReadyCard({ windows })`: the "Telegram
  ready alerts" card; "-" for an unknown delivered count or a zero-sent tap rate.
- `telegram-ready.dom.test.tsx` — tests the summary maths and the card's zero
  and filled states.
- `reviews-card.tsx` — `ReviewsCard({ groups, overall, selected, range,
linkable })`: fractional-star `Stars`, a rating `Distribution` bar chart,
  and either one booth's detailed/paged comments (`BoothDetail`) or an
  all-booths overall average + per-booth comparison list.
- `service-speed-chart.tsx` — `ServiceSpeedChart({ series, range,
peakThroughput })` (trends): a Recharts `ComposedChart`, order-volume bars
  plus an average-wait line with a dashed reference line at the mean.
- `stat-breakdown.tsx` — `StatBreakdownTile`: a `StatTile`-styled button
  wrapping a Radix `Popover` that reveals a per-item breakdown on mouse
  hover or touch tap (pointer-type–aware so iOS doesn't double-fire).
  With an `href` it also links to the orders behind the number: a "View orders"
  row inside the breakdown, or the whole tile when there are no rows.
- Drill-down: `StatsOverview` passes `{ boothId, sinceMs }` through `StatsView`
  to `KpiRow`. Each link carries the exact window start (`since`) so the list
  reproduces the tile: Orders is `status=active` (not cancelled), Revenue is
  `status=active&payment=paid`, Fulfilled is `status=completed` (its tile also
  shows the cancelled count, so the link is labelled "View completed orders").
  Refunds, Avg order and the item breakdowns do not link: history has no
  refund or per-item filter.
- `stats-components.dom.test.tsx` — RTL tests across `KpiRow`, `MarginTable`,
  `ServiceSpeedChart`, and `StatsView` using fixture `StatsSummary`/`TopItem`
  builders.
- `stats-controls.tsx` — `StatsControls({ range, booth, booths,
allowedRanges })` (client): the range-tab + booth `Select` bar; an
  out-of-plan range renders as a locked `Link` to `/dashboard/plan` instead
  of a switch.
- `stats-view.tsx` — `StatsView({ summary, deltas, series, range, boothId,
pro, speed, allTime })`: the main render — pinned KPI strip + best-seller/
  busiest-hour/avg-wait tiles, then (trends) a `Tabs` of Sales/Items/Service
  (lazy-loaded `TrendChart`/`ServiceSpeedChart`/`TopItems` via
  `next/dynamic` so Recharts isn't in the initial bundle) or (free) a capped
  `TopItems` + an upgrade banner. `Stagger` staggers each section's fade-rise
  animation. With no orders it shows an empty state that suggests a wider
  range only when `trends` (more than one allowed range) is true.
- `top-items.tsx` — `TopItems({ items, limit })`: a Recharts horizontal bar
  list, toggleable between "By volume" and "By revenue" ranking.
- `trend-chart.tsx`, `TrendChart({ series, range, title })` (trends): a Recharts
  `AreaChart` of revenue over the window, with an abbreviated Y-axis
  (`formatMoneyCompact`) and a full-precision tooltip.

## Connectivity

`stats-overview.tsx` is the Insights overview view (`/dashboard/insights`),
reached from the dashboard nav; `/dashboard/stats` only redirects there. It computes everything server-side via `@/lib/stats` +
`queries.ts` and hands the result down through `StatsView` (which lazily
imports the Recharts-based children) and `ReviewsCard`. Shared
formatting (`chart-format.ts`) is imported by nearly every chart/tile in this
folder so range labels and wait/hour formatting can't drift between them.

`stat-breakdown.tsx` uses the shared `Popover` from `@merqo/ui/primitives`.

## Parent

[dashboard](../README.md)

Order statistics paginate in a stable id order through the API row cap. A failed
page raises an error rather than showing partial totals. Review displays retain
the documented 500-row global cap. Booth/pass lists paginate; all stats query
booth-ID filters are deduplicated and split into batches of at most 100 IDs.
queries.test.ts covers row caps, large booth filters and later-page failures.
