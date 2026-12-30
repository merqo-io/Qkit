# vendors

## Purpose

The staff vendor list, with drill-down into one vendor.

## Contents

- `page.tsx`: `AdminVendorsPage` (`revalidate = 0`), gated by `requireAdmin()`. Parses `?q=`, `?status=` and `?page=` with `parseAdminVendorListParams` and renders `@merqo/ui`'s `AdminVendorList` from `listVendors` (`@/lib/admin-vendors`): search by stall name or vendor ID (not email, which would put addresses in the URL), a status filter, 25 per page, the most urgent vendors first and then the newest signup. Columns are status, plan with pass hours left, 7d orders, booths, last order and joined date. Four `Stat` tiles above the list cover the whole fleet. A failed read shows the list's failed state.
- `page.dom.test.tsx`: the gate, the columns and filters, the parsed state and the failed state.
- `loading.tsx`: the shared `AdminVendorListSkeleton`. `loading.dom.test.tsx` checks this and `[id]/loading.tsx` (wide layout) against the shared skeletons.
- `[id]/`: the page for one vendor.

## Connectivity

Reached from the "Vendors" tab (`admin/admin-frame.tsx`). Reuses `Stat` from `../stat`.

## Parent

[admin](../README.md)
