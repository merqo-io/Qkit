# insights

## Purpose

The vendor's Insights page at `/dashboard/insights`: the overview and
troubleshooting home. It replaces the separate Stats and History pages and is
structured so more sections can be added next to the existing views.

## Contents

- `page.tsx`: `InsightsPage({ searchParams })` (server, `revalidate = 0`).
  Renders the header and a plain-link tab bar, then only the active view:
  `?view=overview` (default) renders `StatsOverview` from `../stats/`,
  `?view=orders` renders `OrderHistory` from `../completed/`. Tab links keep the booth
  and date window via `insightsTabHref` (`src/lib/vendor-orders/drilldown.ts`):
  Overview to Orders turns the stats range into an exact `since` instant (plus a `from` date), Orders to Overview
  keeps a stats range and maps `today` to `24h`. Other filters are dropped.
- `redirect-target.ts`: `parseInsightsView` and `insightsHref`, which build the
  Insights URL (view pinned, params kept) used by the redirecting
  `/dashboard/stats` and `/dashboard/completed` pages.
- `redirect-target.test.ts`: tests for the redirect mapping.
- `page.dom.test.tsx`: RTL tests for view selection and that only the active view loads.
- `loading.tsx`: Suspense skeleton built from `src/components/skeletons/`.

## Connectivity

Linked from `dashboard-nav.tsx` as "Insights" (also highlighted on
`completed/<orderId>`). Data loading stays in `../stats/` and `../completed/`.

## Parent

[dashboard](../README.md)
