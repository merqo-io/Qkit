# admin/(overview)

## Purpose

The staff overview at `/admin`, on `@merqo/ui`'s `AdminOverview`: needs attention and activation counts in one column; key numbers, recent activity, help articles and the platform banner in the other; then the rows the attention list left out.

## Contents

- `page.tsx`: the route (`revalidate = 0`), gated by `requireAdmin()` before any read. Every query is bounded: fleet totals are `head: true` counts; the signup cohort, new booths and 30 days of orders go through `readAllRows`; `vendor_entitlements` stops at 1000 rows and open help requests at 200, and a figure that hit its limit reads `N+`. Help requests use the service client, because `merqo.support_messages`'s SELECT policy checks `merqo.merqo_team` membership, not `qkit.admins`. Only open orders from the last 14 days can be stuck; their `order_status_events` are read in batches of 100 IDs. Recent activity is the newest rows of `listActivity` (`@/lib/admin-activity`).
- `overview-sections.tsx`: recent activity with the help and banner panels under it, the activation counts, and the full lists below.
- `attention-items.tsx`: maps open help requests and stuck orders to attention rows, three of each, with a row giving the total and linking to the full list below.
- `overview-numbers.ts`: the five key numbers (each naming its period) and the activation funnel counts.
- `loading.tsx`: `AdminOverviewSkeleton`.

A failed read never shows as zero, an empty list or all clear: its figure reads `Unavailable`, its attention source says it could not be loaded, and the banner form is hidden so defaults cannot overwrite the live banner.

`page.queries.test.ts` fails if a query loses its count-head, window or limit.

## Parent

[admin](../README.md)
