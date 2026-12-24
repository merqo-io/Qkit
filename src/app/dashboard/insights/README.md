# insights

## Purpose

The vendor's Insights page at `/dashboard/insights`: the overview and
troubleshooting home. It replaces the separate Stats and History pages and is
structured so more sections can be added next to the existing views.

## Contents

- `page.tsx`: `InsightsPage({ searchParams })` (server, `revalidate = 0`).
  The header carries a `ViewSwitch` (Overview | History); the body is only the
  active view: `?view=overview` (default) renders `OverviewData`, `?view=orders`
  renders `OrderHistory` from `../completed/` (labelled History, the URL value
  stays `orders`). Tab hrefs come from `insightsTabHref`
  (`src/lib/vendor-orders/drilldown.ts`), which keeps the booth and turns the
  Overview window into an exact `since` for History.
- `view-switch.tsx`: client `SegmentedControl` that pushes the tab href inside a transition with an optimistic active value.
- `nav-pending.tsx`: `NavPendingProvider` (one `useTransition` for the page), `PendingContent` (dims by scope: `view` dims the whole view for tab and Overview navigations, `filter` dims only the History results so the toolbar and search box stay solid) and `PendingLink`. The view body sits in a `Suspense` keyed by view, so the header stays and only the content shows `insights-skeletons.tsx`; filter and date changes keep the old content dimmed rather than showing a skeleton. Overview tabs and the comparison basis are client state and never hit the server.
- `insights-skeletons.tsx`: `OverviewSkeleton` and `HistorySkeleton`, sized like the real layouts.
- `overview-data.tsx`: server loader. Reads the vendor's booths and the last 90
  days of orders, starting at a 04:00 SGT business-day boundary so the oldest day is whole (clamped to the plan's widest stats range and an event pass's
  start) through the RLS session client with only the `InsightOrder` columns,
  validates `day` (Zod) and `booth`, falls back to the latest business day with
  orders, and renders `Overview`. With no order in the window it shows "No
  orders in this period" if the vendor has older ones, else the first-time
  "No orders yet" state.
- `overview-orders.ts`: `fetchInsightOrders`, the order read in 1000-row pages (PostgREST max_rows; the first alone, then four at a time) ordered by `created_at` then `id`; a failed page or more than 100k rows throws instead of understating totals; `hasAnyOrder` is the older-orders probe. Both drop test orders and abandoned checkouts. Tested in `overview-orders.test.ts`.
- `overview-model.ts`: pure `buildOverview` that turns orders into serializable
  props (month-grouped days, hero, both comparisons, money rows, what sold, rush
  hours) plus `pickDay`, `dayBoundsMs` and `businessHourMs`. Every row links to
  History through `ordersDrilldownHref` with the exact `since`/`until` (day
  04:00 SGT to 04:00 next day, or the hour) and `back=overview`. Payment rows also pass `status=active` because the payment filter alone would list cancelled orders their counts leave out.
- `overview.tsx`: client UI. A tap info hint beside the date button explains
  that a day runs until 4am. Ghost date button opening a month-grouped popover,
  the hero figure with a dollar comparison, then Money | What sold | Rush tabs.
  The "Change" button flips the comparison between last day out and the same
  weekday last week.
- `use-basis.ts`: the comparison basis, remembered in `localStorage`
  (`qkit.insights.basis`, browser-local, no server round trip).
- `overview-model.test.ts`, `overview.dom.test.tsx`, `overview-data.dom.test.tsx`:
  tests for the model, UI and loader empty states.
- `redirect-target.ts`: `parseInsightsView` and `insightsHref`, which build the
  Insights URL (view pinned, params kept) used by the redirecting
  `/dashboard/stats` and `/dashboard/completed` pages.
- `redirect-target.test.ts`: tests for the redirect mapping.
- `page.dom.test.tsx`: RTL tests for the header switch, view selection and that only the active view loads.
- `loading.tsx`: route fallback: header skeleton plus a neutral switch-and-block skeleton that fits both views (it cannot read `searchParams`).

## Connectivity

Linked from `dashboard-nav.tsx` as "Insights" (also highlighted on
`completed/<orderId>`). History loading stays in `../completed/`; `../stats/` only redirects here.

## Parent

[dashboard](../README.md)
