# admin

## Purpose

Internal admin dashboard, vendor management, activation stats, and support-request resolution. Plans and billing live in merqo; this console only shows each vendor's cached tier. Every route under this folder is gated by `requireAdmin()` (404s non-admins).

## Contents

- `actions.ts` — `"use server"` module, the only staff writes. Each checks `requireAdmin()`, validates its input, then runs through `runAdminAction` (`@/lib/admin-runner`), which writes the audit row after success. Writes use `createServiceClient()` since RLS scopes normal writes to self:
  - `resolveSupportMessage({ id })` — `qkit.support.resolve` (low, runs at once). Marks a `kit_slug=qkit` row in the shared `merqo.support_messages` table resolved; the audit row is about the vendor who asked, read before the update.
  - `setBanner(input: BannerFormInput)` — `qkit.banner.set` (medium, confirmed). Updates the single `platform_settings` row (id=1) behind the site-wide maintenance banner; revalidates `/admin`.
  - `setVendorShowcase({ id, show })` — `qkit.vendor.showcase` (medium, confirmed). Sets `vendors.showcase_on_landing` (the column is in no vendor's UPDATE grant) and busts the `showcase-vendors` cache tag with `updateTag`.
- `actions.test.ts` — the three writes and their audit rows, and refusal of a non-admin before any service client.
- `(overview)/`: the `/admin` route, its skeleton and its mapping helpers. A route group, so child routes do not inherit the overview skeleton.
- `page-width.ts`: `ADMIN_WIDTH`, the width `@merqo/ui`'s admin templates use; the orders, order detail, events, feedback, schema and booth pages take it. Overview and Activity get the same width from their `@merqo/ui` templates. `vendors/` and `vendors/[id]` do not take it yet and keep narrower caps.
- `admin-frame.tsx` — `AdminFrame`, the client wrapper that gives `@merqo/ui`'s `AdminShell` the current path; `ADMIN_TABS` is `adminTabs(admin)`: Overview, Vendors, Orders, Events, Feedback, Schema, Activity.
- `contract.test.ts` — `checkAdminContract` over this folder; `booths/` has no tab on purpose.
- `activity/` — sub-route: the staff activity log.
- `banner-form.tsx` — `BannerForm({ initial: PlatformSettingsConfig })` client component. A `Switch` for `banner_enabled` and a 280-character `Textarea`; "Save banner" opens the shared `AdminActionDialog` and calls `setBanner` only after confirmation.
- `banner-form.dom.test.tsx` — confirm, cancel and initial values.
- `feedback/loading.tsx`: skeleton for the feedback page, built from `src/components/skeletons/`.
- `not-found.tsx` — the admin console 404: the shared `NotFound` from `@merqo/ui` with admin copy and a link back to `/admin`.
- `layout.tsx` — `AdminLayout`. Calls `requireAdmin()` to gate the entire `/admin` subtree, computes an "attention" badge count (open support messages from the shared `merqo.support_messages` table, filtered `kit_slug='qkit'`, read via the service client for the same RLS-membership-gap reason as the overview + pending purchase requests via the RLS-scoped client, via parallel `head:true` counts), renders `AdminFrame` with the brand, notification bell and sign-out form.
- `resolve-message-button.tsx` — `ResolveMessageButton({ id })` client component; calls `resolveSupportMessage({ id })` in a transition, toasts, and `router.refresh()`s.
- `stat.tsx` — `Stat({ label, value, delta?, big?, featured?, delay? })` — a back-office KPI tile (Space Mono numerals) that wraps `@merqo/ui`'s shared `StatTile card` and keeps the fade-rise entrance and flat shell; `Delta({ pct })` renders a period-over-period up/down chip. Used by `admin/vendors/page.tsx` and the vendor detail page.
- `stuck-orders-section.tsx` — `StuckOrdersSection({ stuckOrders, boothNameById, fallbackName?, title?, id? })`. The overview uses it for the stuck orders past the ones its attention list shows. Each booth name links to `/admin/orders/[id]` with an `OrderStatusBadge` and "Stuck for …"; renders nothing for an empty list; paginated. `fallbackName` (default "Unknown booth") lets the caller say when the booth read failed.
- `help-freshness-section.tsx` — `HelpFreshnessSection({ now, articles?, feedback?, feedbackUnavailable? })`. Lists vendor help articles not reviewed for over 90 days (slug, title, age), oldest first, or one line saying none are stale. Reads the in-repo help registry, no database. With `feedback` (the overview runs `qkit.help_feedback_counts()` plus a five-row latest-No-comments query from the admin's own session, RLS admin select on `qkit.help_feedback`, mapped by `summarizeHelpFeedback`) it also lists helpful / not helpful counts per article and the latest "No" comments; `feedbackUnavailable` says those reads failed.
- `help-freshness-section.dom.test.tsx` — covers the stale list helper, a stale row and the none-stale line.
- `stuck-orders-section.dom.test.tsx` — RTL/jsdom coverage: renders nothing for an empty list, renders count/booth name/status/elapsed text for a stuck order, and falls back to "Unknown booth" for an unmatched `booth_id`.
- `vendor-list.tsx` — `VendorList({ vendors: VendorListItem[] })`. Renders the paginated (`Paginated`, page size 15) vendor triage list, one row per vendor linking to `/admin/vendors/[id]`, showing a `StatusChip`, plan, active-pass hours-left, 7d orders, booth count, and last-order date. An empty list renders `@merqo/ui`'s `EmptyState` (`size="compact"`) with "No vendors yet."
- `vendor-status.tsx` — `StatusChip({ status: VendorStatus })`. Colour-coded badge for `attention | expiring | stuck | quiet | new | healthy`, driven by `@/lib/admin/vendor-health`.
- `feedback/` — sub-route: admin view of submitted vendor/customer feedback (NPS + CSAT).
- `vendors/` — sub-route: vendor list + per-vendor (`[id]`) management pages.
- `orders/` — sub-route: read-only order inspector (search plus `[id]` detail).
- `events/` — sub-route: read-only `qkit.ops_events` feed.

Fleet queries read all API pages in stable order. An incomplete read is never shown as a partial total or a false stuck-order alert: the overview marks the figures it feeds as unavailable and keeps the rest of the page. Vendor profile names resolve in batches of eight concurrent RPCs, retaining input order and surfacing lookup failures.

- `loading.tsx` — neutral skeleton for every admin route without its own, so it takes no page's shape. The layout's header and tabs render at once; this fills the content area.
- `loading.dom.test.tsx` — status role, accessible "Loading" label and the hidden decorative skeleton.

## Connectivity

`layout.tsx` wraps every route below it (including `feedback/` and `vendors/`) and provides the shared attention-bell count; pages and server actions also invoke `requireAdmin()` before privileged work; `feedback/` and `vendors/` are sub-routes reusing `Stat`, `StatusChip`, `VendorManage`, and `ResolveMessageButton` from this folder rather than duplicating them. `(overview)/page.tsx` is the overview dashboard, built from `@merqo/ui`'s `AdminOverview` and this folder's `BannerForm`, `StuckOrdersSection`, `HelpFreshnessSection` and `ResolveMessageButton`. `actions.ts` is called by `pricing-section.tsx`, `banner-form.tsx`, `vendor-manage.tsx`, `resolve-message-button.tsx`, `resolve-request-button.tsx`, and by `admin/vendors/[id]/page.tsx` (indirectly via `VendorManage`/`ResolveMessageButton`) — all client components trigger these server actions via `useTransition`, then `router.refresh()`.

## Parent

[app](../README.md)

Every page and action is gated by `requireAdmin()`, which needs `aal2`; a password-only session is redirected to `/mfa`. Service-client imports carry an eslint-disable reason.
