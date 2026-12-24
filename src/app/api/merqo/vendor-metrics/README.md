# vendor-metrics

## Purpose

`GET /api/merqo/vendor-metrics?email=` returns a vendor's own headline figures
for the qkit tile on merqo's vendor dashboard. The response contract is owned by
merqo (`src/lib/vendor-metrics-schema.ts` there):
`{ product: "qkit", generated_at, metrics: [{ key, label, value, hint? }] }`,
with the headline metric first. An optional `overview` object beside `metrics`
feeds the hub's vendor overview page.

## Contents

- `route.ts`: bearer check (`MERQO_METRICS_SECRET`), email validation, rate
  limit (30 per 60s), vendor lookup, then one orders read that serves both the
  metrics and the overview and reaches no further back than they need, because
  the hub times out after 2 seconds. Status codes: 401, 400, 429, 404, 503.
- `route.test.ts`: contract shape, status codes, which orders count, Singapore
  day boundaries, paging, plan limits, and overview failures and deadline.

The metrics are built by `computeVendorMetrics`
(`@/lib/merqo/vendor-metrics`): `orders_7d`, `sales_7d` and `orders_today`
(Singapore calendar day). A plan whose stats do not cover 7 days (Free) gets
`orders_today` only, and a pass-only vendor's figures start at the Event Pass.
Both `metrics` and `overview` skip test orders and abandoned checkouts
(`REAL_ORDER_FILTER`).

## Overview

`{ sales: { today, yesterday, week }, has_sales, setup: { has_booth, has_menu,
booth_open } }`, built by `readOverview` (`@/lib/merqo/overview`). Each period is
`{ cents, count }` of live orders with settled money, by `created_at`, on
Singapore days; `week` is today and the 6 days before. Today and yesterday are
never clamped by the plan. `week` is null when the plan does not show 7 days or
an Event Pass started after the week did. `booth_open` means a booth the plan
serves is inside its hours.

`overview` is left out when any of its reads fails, or is not done 1500 ms into
the request; `metrics` still returns 200. A failed read is never sent as zero or
false.
