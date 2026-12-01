# new

## Purpose

Create-booth page — the plan-gated entry point for a vendor's first (or next) booth.

The "New booth" and "Set up for an event" titles render through the shared `PageHeader`; the event intro is its description.

## Contents

- `loading.tsx`: Suspense skeleton mirroring this route's page layout, built from `src/components/skeletons/`.
- `page.tsx` — `NewBoothPage({ searchParams })` (server, `revalidate = 0`): counts the vendor's existing booths and redirects to `/dashboard/plan` if `canAddBooth(entitlement, count)` is false (RLS is the real backstop; this just avoids sending the vendor into a form that will fail to save), otherwise renders `BoothForm` (from `../booth-form`) with no `initial` data, passing the vendor's `social_links` as `vendorSocialLinks` for the form's "Social links" override section and what the vendor has on file in paykit (`vendorPaymentSetup`, `@/lib/paykit/payment-setup`) as `paymentSetup`, which the Payment section names read-only: the new booth still opens taking no payment. When `?mode=event` is present (the "Set up for an event" entry point), swaps the plain "New booth" heading for event-mode intro copy plus a "buy an event pass" link to `/dashboard/plan`, and passes `eventMode` down to `BoothForm` so its walk-up-default state (migration 0080) starts on. The create form no longer shows that toggle, so it is submitted as on and can be changed under "More settings" after the first save.
- `page.dom.test.tsx` — RTL test (mocked `requireEntitledVendor`/`canAddBooth`/`createServerClient`, `BoothForm` stubbed) awaiting the async page component directly: the plain-mode heading + `eventMode: false` by default, the event-mode heading/copy/"buy an event pass" link + `eventMode: true` for `?mode=event`, that what paykit holds reaches the form with no stored setting, and that the plan-gate redirect still fires in event mode.

## Connectivity

Linked from the empty-state "Add your first booth" and "Set up for an event" CTAs on `realtime-order-board.tsx` and the "New booth" button on `booths/page.tsx`; renders the shared `booth-form.tsx`, which calls `saveBooth` in `../actions.ts` on submit and redirects back to `/dashboard/booths`.

The new-booth gate sends vendors on a plan without multi-booth (anything but the qkit tier or a running Event Pass) to the plan page; the plan page has no purchase flow, plans are changed in Merqo.

## Parent

[booths](../README.md)
