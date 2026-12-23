# vendor-metrics

## Purpose

`GET /api/merqo/vendor-metrics?email=` returns a vendor's own headline figures
for the qkit tile on merqo's vendor dashboard. The response contract is owned by
merqo (`src/lib/vendor-metrics-schema.ts` there):
`{ product: "qkit", generated_at, metrics: [{ key, label, value, hint? }] }`,
with the headline metric first.

## Contents

- `route.ts`: bearer check (`MERQO_METRICS_SECRET`), email validation, rate
  limit (30 per 60s), vendor lookup, then a read of only the window the figures
  need, because the hub times out after 2 seconds. Status codes: 401, 400, 429,
  404, 503.
- `route.test.ts`: contract shape, status codes, test orders, window boundaries
  and plan limits.

The metrics are built by `computeVendorMetrics`
(`@/lib/merqo/vendor-metrics`): `orders_7d`, `sales_7d` and `orders_today`
(Singapore calendar day). A plan whose stats do not cover 7 days (Free) gets
`orders_today` only, and a pass-only vendor's figures start at the Event Pass.
