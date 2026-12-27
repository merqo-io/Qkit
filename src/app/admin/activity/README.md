# admin/activity

## Purpose

`/admin/activity`, the staff activity log over `qkit.admin_audit`.

## Contents

- `page.tsx` — calls `requireAdmin()`, parses `?action=`, `?from=`, `?to=`, `?page=` and `?vendor=`, loads through `listActivity` (`@/lib/admin-activity`) and renders `@merqo/ui`'s `AdminActivityPage`. A failed read shows the shared failed state.
- `loading.tsx` — the shared `AdminActivityPageSkeleton`.
- `page.dom.test.tsx` — access check, URL filters and the failed state.

## Connectivity

Action names and labels come from `@/lib/admin-manifest` (`admin` capabilities and `LEGACY_ACTIONS`).

## Parent

[admin](../README.md)
