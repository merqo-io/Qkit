# pay

## Purpose

The pay step for an order that has no number yet. `placeOrder`
(`src/app/o/[code]/actions.ts`) defers assigning `order_number` for any
payment-required order (see migration 0087), so `OrderForm` redirects here
(`/order/{boothId}/pay?t={token}`) instead of to the numbered `[orderNumber]/`
status page when `placeOrder` returns a null `orderNumber`. Every entry to
this route is a hard navigation (`goToPay` in `src/lib/go-to-pay.ts`): a
client-side one would render the page twice, because its redirect to PayKit
is cross-origin, and each render makes a `createCheckout` call. The error
state's "Try again" is a plain anchor for the same reason.

The customer does not pay on this route. It sends them to a page PayKit
hosts, where they see the payment code, attach a screenshot and tap "I've
paid"; PayKit then sends them back here. On that return the order is claimed
on PayKit's side, so `loadPreClaimContext` gives it its number and this page
redirects to the numbered status page. If the customer closes the tab on
PayKit's page instead, PayKit's callback (`/api/paykit/payment-status`)
gives the order its number anyway.

## Contents

- `page.tsx` — `PayPage` (route entry, `revalidate=0`): validates `boothId`
  as a UUID and `t` (the access token) as present and well-formed
  (`notFound()` otherwise), reads this app's own origin (`requestOrigin`,
  `notFound()` when the request names no host of ours) and calls
  `loadPreClaimContext(boothId, token, origin)` (`notFound()` on null: a bad
  token, or an order that never required payment). Then, by state: `placed`
  redirects to the numbered page, `pay` redirects to PayKit's `pay_url`,
  `cancelled` and `expired` render a closed-order notice that says not to pay,
  and `unavailable` renders "Could not open the payment page" with a "Try
  again" link back to this route.
- `page.dom.test.tsx` — RTL test rendering `PayPage` directly: the
  `notFound()` branches (invalid booth, missing token, null context, no host),
  each redirect, and the closed and unavailable notices.
- `loading.tsx` — skeleton in the page's narrow column while `loadPreClaimContext` resolves. It sits here, not in `[boothId]/`, so it does not wrap the order status or pickup pages. Blocks are the shared `Skeleton` primitive.
- `loading.dom.test.tsx` — status role, accessible "Loading" label and the hidden decorative skeleton.

## Connectivity

Reached only via `OrderForm`'s redirect (`src/components/order/
order-form.tsx`) when `placeOrder` returns `orderNumber: null`, and as the
`return_url` PayKit sends the customer back to. It calls `loadPreClaimContext`
(`../[orderNumber]/payment-actions.ts`), which calls PayKit's checkout API.
`return_url` must be on the origin PayKit has registered for QKit
(`kit_api_keys.return_origin`), so a deployment on a new origin cannot use
this step until that is set.

## Parent

[[boothId]](../README.md)
