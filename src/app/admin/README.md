# admin

## Purpose

Internal admin dashboard, vendor management, activation stats, and support-request resolution. Plans and billing live in merqo; this console only shows each vendor's cached tier. Every route under this folder is gated by `requireAdmin()` (404s non-admins).

## Contents

- `actions.ts` — `"use server"` module, all admin-only mutations (each starts with `await requireAdmin()` and writes via `createServiceClient()` since RLS scopes normal writes to self):
  - `resolveSupportMessage({ id })` — mark a `kit_slug=qkit` row in the shared `merqo.support_messages` table resolved (via `.schema("merqo")` on the service client — service-role bypasses RLS regardless of schema); audits against the message's `user_id`.
  - `setBanner(input: BannerFormInput)`, updates the single `platform_settings` row (id=1) that drives the site-wide maintenance banner rendered by the root layout (`src/app/layout.tsx`); informational only, never blocks ordering or the dashboard; revalidates `/admin`.
  - `setVendorShowcase({ id, show })` — set `vendors.showcase_on_landing` (service client; the column is in no vendor's UPDATE grant), audit it as `set_vendor_showcase`, and bust the `showcase-vendors` cache tag with `updateTag`.
  - `recordAudit()` (private) — best-effort insert into `admin_audit`, logged but never blocks the action it records.
- `actions.test.ts`, Vitest coverage of `resolveSupportMessage` and `setBanner` against mocked Supabase fluent chains (admin_audit/platform_settings/support_messages).
- `activation-funnel.tsx`, `ActivationFunnelView({ funnel: ActivationFunnel })`. Renders the 4-stage vendor activation funnel (Signed up → Created a booth → Took an order → Paid) as drop-off bars with step-over-step conversion percentages.
- `admin-nav.tsx` — `AdminNav` client component; the tab strip (Overview / Vendors / Feedback) linking `/admin`, `/admin/vendors`, `/admin/feedback`, highlighting the active tab via `usePathname()` with `aria-current="page"`; links are `min-h-11` touch targets. The strip scrolls sideways on narrow screens.
- `audit-log.tsx` — `AdminAuditLog({ entries: AuditLogEntry[] })` client component; the client boundary around `@merqo/ui`'s `AuditLogTable`. Owns `humanizeAction` (the `formatAction` callback) so the server-rendered `page.tsx` passes only the serializable `entries` array — `AuditLogTable` is a Client Component, so its function callbacks must be defined within the client boundary.
- `banner-form.tsx` — `BannerForm({ initial: PlatformSettingsConfig })` client component (Save is the shared `AsyncSubmitButton` inside a form). Toggles `banner_enabled` (a shadcn `Switch`) and edits `banner_message` (280-char `Textarea`), saves via `setBanner` in a transition, toasts, and `router.refresh()`s.
- `banner-form.dom.test.tsx` — RTL/jsdom coverage of `BannerForm`: toggling the switch and editing the message calls `setBanner` with the new values, and the form reflects its `initial` props on mount.
- `feedback/loading.tsx`: skeleton for the narrower (max-w-3xl) feedback page, built from `src/components/skeletons/`.
- `not-found.tsx` — the admin console 404: the shared `NotFound` from `@merqo/ui` with admin copy and a link back to `/admin`.
- `layout.tsx` — `AdminLayout`. Calls `requireAdmin()` to gate the entire `/admin` subtree, computes an "attention" badge count (open support messages from the shared `merqo.support_messages` table, filtered `kit_slug='qkit'`, read via the service client for the same RLS-membership-gap reason as `page.tsx` below + pending purchase requests via the RLS-scoped client, via parallel `head:true` counts), renders the header (brand, notification bell, sign-out form) and `<AdminNav>`.
- `page.tsx`, `AdminPage`, the overview route (`revalidate = 0`). Every query is bounded: fleet totals (vendors, signups 7d and the prior 7d, active booths, landing CTA clicks) are `head: true` counts; the funnel, GMV, orders delta, active vendors and stuck orders read a 30-day (orders 14-day) `created_at` window through `readAllRows`; paid vendors come from a filtered, limited `vendor_entitlements` read; help requests are capped at 200. `page.queries.test.ts` fails if a query loses its count-head, window or limit. Open help requests come from the shared `merqo.support_messages` table (filtered by `kit_slug='qkit'`) via the service client with a schema override, the same RLS gap as the feedback page's vendor-NPS read (`merqo.support_messages`'s SELECT policy checks `merqo.merqo_team` membership, not `qkit.admins`). Stuck orders use paginated `order_status_events` reads for non-terminal orders, in batches of 100 order IDs after the main `Promise.all`; `@/lib/stuck-orders`'s `statusSinceByOrder`/`findStuckOrders` turn that into the flagged list. Help-request times render through `formatStamp` (Singapore time, SGT label). Renders `BannerForm` (the maintenance-banner toggle, falling back to `DEFAULT_PLATFORM_SETTINGS` if the row is unset), `ActivationFunnelView` (a 30-day signup cohort), `StuckOrdersSection`, `Stat` tiles, and `AdminAuditLog` (the client wrapper over `@merqo/ui`'s `AuditLogTable`, admin_id as `actor`, `humanizeAction` as `formatAction`, `humanizeDetail`-flattened JSONB as `detail`) for recent admin activity.
- `resolve-message-button.tsx` — `ResolveMessageButton({ id })` client component; calls `resolveSupportMessage({ id })` in a transition, toasts, and `router.refresh()`s.
- `stat.tsx` — `Stat({ label, value, delta?, big?, featured?, delay? })` — a back-office KPI tile (Space Mono numerals) that wraps `@merqo/ui`'s shared `StatTile card` and keeps the fade-rise entrance and flat shell; `Delta({ pct })` renders a period-over-period up/down chip. Used throughout `admin/page.tsx`, `admin/vendors/page.tsx`, and the vendor detail page.
- `stuck-orders-section.tsx` — `StuckOrdersSection({ stuckOrders: StuckOrder[], boothNameById: Map<string, string> })`. Each booth name links to `/admin/orders/[id]`. Renders nothing when `stuckOrders` is empty; otherwise the same inbox-row visual language as the Upgrade requests / Help requests sections above it (booth name, `OrderStatusBadge`, "Stuck since …" via `@/lib/orders`'s `elapsedLabel`), paginated.
- `help-freshness-section.tsx` — `HelpFreshnessSection({ now, articles?, feedback? })`. Lists vendor help articles not reviewed for over 90 days (slug, title, age), oldest first, or one line saying none are stale. Reads the in-repo help registry, no database. With `feedback` (`page.tsx` runs `qkit.help_feedback_counts()` plus a five-row latest-No-comments query from the admin's own session, RLS admin select on `qkit.help_feedback`, mapped by `summarizeHelpFeedback`) it also lists helpful / not helpful counts per article and the latest "No" comments; `page.tsx` passes null when the table is missing.
- `help-freshness-section.dom.test.tsx` — covers the stale list helper, a stale row and the none-stale line.
- `stuck-orders-section.dom.test.tsx` — RTL/jsdom coverage: renders nothing for an empty list, renders count/booth name/status/elapsed text for a stuck order, and falls back to "Unknown booth" for an unmatched `booth_id`.
- `vendor-list.tsx` — `VendorList({ vendors: VendorListItem[] })`. Renders the paginated (`Paginated`, page size 15) vendor triage list, one row per vendor linking to `/admin/vendors/[id]`, showing a `StatusChip`, plan, active-pass hours-left, 7d orders, booth count, and last-order date. An empty list renders `@merqo/ui`'s `EmptyState` (`size="compact"`) with "No vendors yet."
- `vendor-status.tsx` — `StatusChip({ status: VendorStatus })`. Colour-coded badge for `attention | expiring | stuck | quiet | new | healthy`, driven by `@/lib/admin/vendor-health`.
- `feedback/` — sub-route: admin view of submitted vendor/customer feedback (NPS + CSAT).
- `vendors/` — sub-route: vendor list + per-vendor (`[id]`) management pages.
- `orders/` — sub-route: read-only order inspector (search plus `[id]` detail).
- `events/` — sub-route: read-only `qkit.ops_events` feed.

Fleet queries read all API pages in stable order. An incomplete page fails the render instead of displaying partial totals or false stuck-order alerts. The recent audit log remains intentionally limited to 60 entries. Vendor profile names resolve in batches of eight concurrent RPCs, retaining input order and surfacing lookup failures.

- `loading.tsx` — skeleton for every admin route below the layout (overview, vendors, feedback, vendor detail), all of which await queries. The layout's header and tabs render at once; this fills the content area. Blocks are the shared `Skeleton` primitive, not hand-rolled pulse divs.
- `loading.dom.test.tsx` — status role, accessible "Loading" label and the hidden decorative skeleton.

## Connectivity

`layout.tsx` wraps every route below it (including `feedback/` and `vendors/`) and provides the shared attention-bell count; pages and server actions also invoke `requireAdmin()` before privileged work; `feedback/` and `vendors/` are sub-routes reusing `Stat`, `StatusChip`, `VendorManage`, and `ResolveMessageButton` from this folder rather than duplicating them. `page.tsx` is the overview dashboard, built from this folder's own components (`ActivationFunnelView`, `PricingSection`, `BannerForm`, `Stat`, `StuckOrdersSection`, the two resolve buttons) plus `AdminAuditLog` (its client wrapper over the shared `@merqo/ui` `AuditLogTable`) and a lazy import of `dashboard/stats/trend-chart`. `actions.ts` is called by `pricing-section.tsx`, `banner-form.tsx`, `vendor-manage.tsx`, `resolve-message-button.tsx`, `resolve-request-button.tsx`, and by `admin/vendors/[id]/page.tsx` (indirectly via `VendorManage`/`ResolveMessageButton`) — all client components trigger these server actions via `useTransition`, then `router.refresh()`.

## Parent

[app](../README.md)

Every page and action is gated by `requireAdmin()`, which needs `aal2`; a password-only session is redirected to `/mfa`. Service-client imports carry an eslint-disable reason.
