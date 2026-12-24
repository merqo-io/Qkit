# plan

## Purpose

Plan page. Shows the vendor's current tier, a countdown for a running Event Pass, and merqo's plan ladder with live prices. Plans are bought and changed in the vendor's merqo account; QKit stores no prices.

## Contents

- `loading.tsx`: Suspense skeleton mirroring this route's page layout, built from `src/components/skeletons/`.
- `page.tsx` - `PlanPage()` fetches the catalog with the kit bearer header (omitted when the secret is unset); (server, `revalidate = 0`): resolves `entitlement` via `requireEntitledVendor()` and renders a tier badge, `PassCountdown` for a running Event Pass (or a dated notice for a scheduled one), a link to the merqo account (`MERQO_BASE_URL` + `/dashboard`, new tab), and `@merqo/ui`'s `PricingLadder` (which since v0.46.0 renders a pilot notice above the plans) fed by `fetchPlanCatalog(MERQO_BASE_URL)`, with QKit highlighted, the vendor's tier marked through `descriptions`, and the `headline`, `showBillingToggle`, `showComparison` and `showFaq` paywall props on. A null catalog renders the current plan and a "prices unavailable" line.
- `page.dom.test.tsx` - mocks `fetchPlanCatalog`; asserts the ladder, the headline, billing toggle, comparison table and FAQ, the pilot notice, QKit highlight, current-tier marker, the null-catalog fallback with no price text, and the scheduled-pass notice.
- `pass-countdown.tsx` - `PassCountdown({ expiresAt })` client component: live minute-ticking countdown formatted as `Xd Yh left` / `Xh Ym left` / `Xm left`, with the expiry in a fixed SGT string so server and client render the same text.

## Connectivity

Reachable from `dashboard-nav.tsx`'s account menu. Reads the entitlement from `@/lib/supabase/get-entitlement`, which resolves the cache merqo pushes to `/api/merqo/entitlement`.

## Parent

[dashboard](../README.md)
