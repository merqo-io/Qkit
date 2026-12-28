# qr

## Purpose

Printable QR-code poster page for one booth, with a token-regenerate action for invalidating old codes.

## Contents

- `loading.tsx`: Suspense skeleton mirroring this route's page layout, built from `src/components/skeletons/`.
- `booth-qr-poster.tsx` — `BoothQrPoster({ boothId, name, isActive, overLimit, maxBooths, code, goLive })` client component: renders the booth name, an `react-qr-code` `QRCode` for `${origin}${orderPath(code)}` (origin resolved client-side via `useSyncExternalStore` to avoid an SSR hydration mismatch, with a `NEXT_PUBLIC_DEMO_ORIGIN_OVERRIDE` escape hatch for demo recordings so localhost never shows on camera), a fallback link to type manually, a screen-only "booth is off" notice when `!isActive` and a screen-only over-plan-limit warning when `overLimit` (naming how many live booths the plan serves, from `maxBooths`), Print (`window.print()`) and Download PNG (renders the SVG to a 1024px canvas via an offscreen `Image`+`canvas` with a white quiet zone of at least 4 modules, as the on-screen and printed code has too, downloads as `{slug}-qr.png`) buttons, and embeds `RegenerateButton`.
- `mark-qr-viewed.tsx` — `MarkQrViewed({ boothId })`: records in localStorage that the QR page was seen, which the dashboard setup checklist uses for its Go live step.
- `open-booth-button.tsx` — `OpenBoothButton({ boothId })`: client button that calls `toggleBoothActive(boothId, true)` (so the plan's open-booth cap applies) and refreshes the page.
- `place-test-order.ts` — `placeTestOrder(boothId)` server action: Zod-checks the id, refuses a paused booth, a booth that takes payment and a menu with no available item, then calls `place_walkup_order` (which checks the caller owns the booth) with `p_is_test: true`, one item (preferring one with no required options; otherwise the first available item with the first choice of each required single-choice group sent as `options: [{ group, choice }]` by label), customer name `TEST ORDER` and `p_paid: false`. The order is flagged `orders.is_test` (migration 0152), so stats, billing, stock, limits and printing ignore it. `place-test-order.test.ts` covers it.
- `test-order-button.tsx` — `TestOrderButton({ boothId })`: client button for `placeTestOrder`; toasts the order number or the error and refreshes.
- `turn-on-payment-button.tsx` — `TurnOnPaymentButton({ boothId })`: calls `turnOnBoothPayment` from the `off` payment row.
- `go-live-card.tsx` — `GoLiveCard({ boothId, code, menuReady, isActive, hasOrder, takesPayment, paymentRow })`: the "Go live" checklist shown above the poster. Ticks Menu ready (at least one available item), renders the `paymentRow` slot, ticks Open for orders (with an `OpenBoothButton` while the booth is paused), ticks Place a test order once the booth has any order, shows `TestOrderButton` when `takesPayment` is off, the booth is open with a menu and has no order yet, and always has a button opening the real customer page `orderPath(code)` in a new tab (copy says a real payment is needed when `takesPayment` is on). `PaymentRow({ boothId, payment, paymentUrl })` is the Payment row (`notNeeded`: the booth's Take payment switch is off and PayKit holds nothing; ticked as "Payment not needed" with no action; `off`: same label, but PayKit has details, so `TurnOnPaymentButton` is offered; `ready`: PayKit has details and the switch is on, "Change payment"; `missing`: "Set up payment", `unknown` when PayKit is unreachable: no tick and "Check payment in PayKit", `checking`: the Suspense placeholder). Its link opens in the same tab so PayKit's `return_to` lands back on this page. `go-live-card.dom.test.tsx` tests the states.
- `booth-has-order.ts` — `boothHasOrder(supabase, boothId)`: true when the booth has any order, test (even cancelled) or real, so placing the free test order ticks the Go live step and hides its button; `booth-has-order.test.ts` covers it.
- `payment-step.ts` — `paymentStepOf(state, takesPayment)` maps a `PaymentSetup` state and the booth's switch to a `PaymentStep` (switch off gives `notNeeded`, or `off` when PayKit has details); `payment-step.test.ts` covers it.
- `page.tsx` builds the PayKit link with `return_to` set to this page's absolute address (origin from `requestOrigin()`), and awaits PayKit inside a Suspense boundary so the poster streams first. The route is dynamic (`revalidate = 0`, and it reads cookies and headers) and PayKit is fetched `no-store`, so coming back from PayKit shows the fresh tick.
- `page.tsx` — `BoothQrPage({ params })` (server, `revalidate = 0`): calls `requireVendor()`, loads the booth (`id, name, is_active, short_code, menu_items`) plus the vendor's PayKit setup, passes a `GoLiveCard` to the poster's `goLive` slot, RLS-scoped (foreign id → `null` → `notFound()`), renders `BoothQrPoster`.
- `booth-qr-poster.dom.test.tsx` — RTL/jsdom tests for `BoothQrPoster`: the screen-only over-limit warning, no warning for a serving booth, the paused notice, and the white margin on screen and in the PNG.
- `regenerate-button.dom.test.tsx` — RTL/jsdom tests for `RegenerateButton`: confirms the modal names the specific booth, calls `regenerateShortCode(boothId)` on confirm, and does not call it when cancelled.
- `regenerate-button.tsx` — `RegenerateButton({ boothId, boothName })` client component: an `AlertDialog`-gated "Regenerate QR" control (rotating the token invalidates every printed/saved QR, so it requires confirming a dialog that names the booth explicitly) that calls `regenerateShortCode` from `../../actions` inside a transition, toasts, and `router.refresh()`s on success.

## Connectivity

Reached from `booth-list.tsx`'s QR button and from `BoothQrPoster`'s own "Back to booths" `BackButton` (`@merqo/ui`). `page.tsx` loads the vendor's booths, works out `overLimit` with `servableBoothIds`, and hands it, with the plan's `maxBooths`, to `booth-qr-poster.tsx`, which embeds `regenerate-button.tsx`; `regenerate-button.tsx` calls `regenerateShortCode` in `../../actions.ts` (two levels up, the `booths/actions.ts` shared with the booth form), which revalidates this same `qr` page path after rotating the code.

## Parent

[[boothId]](../README.md)

## Arrival poster

On a booth that holds prep and uses `qr_scan`, `arrivalPoster` adds a choice between the ordering poster and an arrival poster for `/order/[boothId]/arrive`. The arrival one has its own heading and frame, and a caption in its PNG.
