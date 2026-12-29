# [id]

## Purpose

Per-booth admin inspector route, keyed by booth id.

## Contents

- `page.tsx` — async server component; loads the booth, vendor board settings, entitlement and activity, then renders the config checks and the settings sections shaped by `@/lib/admin/booth-inspector`.
- `page.dom.test.tsx` — 404 paths, admin gate, sections and checks.

## Connectivity

Linked from the booth list on `admin/vendors/[id]`. Rules live in `src/lib/admin/booth-checks.ts`; see the parent README.

The page uses the shared staff width (`ADMIN_MAIN` from `@merqo/ui`); on a wide screen its sections flow into two columns.

## Parent

[booths](../README.md)

The stall name is read with `vendorStallNames` (`@/lib/admin/vendor-names`), so opening the page writes nothing.
