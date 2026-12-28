# admin/activity

## Purpose

`/admin/activity`, the staff activity log over `qkit.admin_audit`.

## Contents

- `page.tsx` — calls `requireAdmin()`, parses `?action=`, `?from=`, `?to=`, `?page=` and `?vendor=`, loads through `listActivity` (`@/lib/admin-activity`) and renders `@merqo/ui`'s `AdminActivityPage`. A failed read shows the shared failed state.
- `loading.tsx` — the shared `AdminActivityPageSkeleton`.
- `page.dom.test.tsx` — access check, URL filters and the failed state.

## Connectivity

The vendor detail page links here with `?vendor=<id>`. That view holds rows targeting the vendor, plus the order and provisioning rows written under the vendor's own id; staff actions by the same account are left out.

Action names and labels come from `@/lib/admin-manifest` (`admin` capabilities and `LEGACY_ACTIONS`).

## Parent

[admin](../README.md)
