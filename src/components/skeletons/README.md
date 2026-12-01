# skeletons

## Purpose

Shaped placeholders for the `loading.tsx` files under `src/app`, so each route
shows the outline of its real page and nothing jumps when content arrives.

## Contents

- `loading-region.tsx`: `LoadingRegion`, the `role="status"` / `aria-busy` wrapper with the single sr-only "Loading" label.
- `page-skeletons.tsx`: `PageHeaderSkeleton`, `CardSkeleton`, `FormSkeleton`, `RowListSkeleton`, the building blocks for dashboard pages.
- `board-skeleton.tsx`: `BoardSkeleton`, the live order board (header, booth row, filter bar, three columns at lg, a tab bar and one column below).
- `queue-display-skeleton.tsx`: `QueueDisplaySkeleton`, the dark TV queue display (Preparing, Ready, ordering QR).

## Connectivity

Server-component safe: they import only `Skeleton` from `@merqo/ui/primitives` and render static markup. Consumed by the `loading.tsx` files in `src/app/dashboard/**` and `src/app/order/[boothId]/display/`.
