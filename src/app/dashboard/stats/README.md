# stats

## Purpose

The retired Stats page. `/dashboard/stats` only redirects to Insights; the
Overview that replaced it lives in `../insights/`. What stays here is the
order read helper the sales summary API shares.

## Contents

- `page.tsx` — `StatsRedirect`: redirects `/dashboard/stats` to
  `/dashboard/insights?view=overview`, keeping every query param
  (`insightsHref` from `../insights/redirect-target`).
- `queries.ts` — `fetchOrders(supabase, boothIds, gte, lt?)`: this vendor's
  order rows for a window, items parsed, paginated in a stable id order through
  the API row cap, booth-ID filters deduplicated and split into batches of at
  most 100. Test orders and abandoned checkouts are left out. A failed page raises an error rather than returning partial totals.
  Used by `src/app/api/v1/sales/summary/route.ts`.
- `queries.test.ts` — covers row caps, large booth filters and later-page
  failures.

## Connectivity

Only the sales summary route imports `queries.ts`. The Insights page reads its
own narrow order columns through `../insights/overview-data.tsx`.

## Parent

[dashboard](../README.md)
