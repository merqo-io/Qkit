# [id]

## Purpose

One vendor's staff page, keyed by vendor id.

## Contents

- `page.tsx`: `AdminVendorDetailPage` (`revalidate = 0`), gated by `requireAdmin()`. Renders `@merqo/ui`'s `AdminVendorPage` from `loadVendor` (`@/lib/admin-vendors`): header with status and key facts (plan, orders, revenue, active booths, last order), the landing page control as the action, needs attention (open help requests, a pass about to end, stalled setup, booth config errors), the panels in the wide layout (Activation and Booths in the first column; Recent orders, Help requests and Plan in the second), then the ten newest activity rows with "All activity" to `/admin/activity?vendor=<id>`. An invalid or unknown id is `notFound()`; a failed read shows the whole-page failed state. When only the activity read fails, the page passes `activity: null`, so Recent activity alone shows "Could not load recent activity." with "Try again" and "All activity". Viewing writes nothing.
- `panels.tsx`: `vendorPanels(vendor)`, the activation timeline, booths (each links to `/admin/booths/[id]` with error and warning badges), the ten most recent orders (each links to `/admin/orders/[id]`), help requests (open ones get a `ResolveMessageButton`) and the cached plan and Event Pass. Times read in Singapore time through `formatStamp`.
- `showcase-toggle.tsx`: `ShowcaseToggle({ vendorId, initial })` client component; shows whether the vendor is listed, with a button that confirms through the shared `AdminActionDialog` before calling `setVendorShowcase`. The helper text says to get the vendor's permission first, and the dialog says what becomes public or is removed.
- `loading.tsx`: the shared `AdminVendorPageSkeleton` in the same wide layout.
- `page.dom.test.tsx`: the gate, not found, failed state, failed and empty activity, section order, panels and their column split.
- `showcase-toggle.dom.test.tsx`: confirmation by touch, both directions.

## Connectivity

Reuses `ResolveMessageButton` from `../../resolve-message-button`. Linked from the vendor list, booth and order pages, the events feed and the Overview help requests.

## Parent

[vendors](../README.md)
