# [code]

Printing policy (2026-10-27): placement and payment claims never queue labels. Confirmed payments queue after the local payment mirror is written; non-payment orders queue after vendor Start. The helper rechecks current status and printing opt-in. Migration `0107` makes new printing-enabled non-payment orders wait for Start, including walk-ups. Customer arrival records `confirmed` fulfillment on these booths so Start stays available. PrintKit deduplicates by order UUID. See `docs/meta/2026-10-27-printing-stage-gate.md`.

## Purpose

Customer menu + cart + checkout for a booth, keyed by its short QR code —
the current (non-legacy) customer ordering entry point.

## Contents

- `actions.ts` — `placeOrder(code, input, idempotencyKey)` server action (a
  placed order releases this browser's basket hold, best-effort):
  validates `code`/`idempotencyKey`/`input` (`placeOrderSchema`), applies a
  best-effort flood guard (`rateLimit`, fails open: 8/60s per IP and
  server-set session cookie from `orderSessionId`, plus 60/60s per IP overall,
  so shared venue Wi-Fi is not throttled as one customer), normalizes
  a blank/whitespace-only `customerPhone` to `undefined` (so "left blank" and
  "never typed" are indistinguishable to the RPC), then calls the
  `place_order` RPC with `p_customer_phone`, on the service-role client (see
  `@/lib/ordering-rpc`). Wrong
  discount codes are counted in buckets shared with `checkDiscountCode`: 10 per
  10 minutes per booth, IP and browser session, 60 per booth and IP. A full
  bucket (`rateLimitReached`, read before the code is evaluated) gets the
  wrong-code message ("Code not valid"); only an answer of that message counts,
  so a good code is free however often it is re-checked, and an order without a
  code is never affected. The preview also keeps a 20 per minute per IP flood
  limit. Maps known Postgres `RAISE`
  prefixes (`ORDER_EXPIRED`/`ORDER_UNSERVABLE`/`ORDER_SOLD_OUT`/
  `ORDER_ITEM_UNAVAILABLE`/`ORDER_RATE_LIMITED`) to customer-facing messages
  via `messageFor()`, logs only the genuinely-unexpected failures, and on
  success fires the `order_placed` analytics event, then fires
  `notifyVendorTelegram` (from `./notify.ts`, see below), skipping both when
  the RPC reports `replayed` (that order was announced already), and
  returns `{ orderNumber, boothId, accessToken }`.
- `notify.ts` — **not** a `"use server"` file, deliberately: every export of
  a `"use server"` file becomes its own independently client-callable Server
  Action regardless of who imports it, and these two are only ever meant to
  be called from `placeOrder` here and `finalizePaidOrder`
  (`order/[boothId]/[orderNumber]/finalize-paid-order.ts`) — never a client
  component. Keeping them in a plain module closes that unintended public
  endpoint (a client that knew a real `boothId`/`orderNumber` could otherwise
  invoke either directly, bypassing `placeOrder`'s own validation and rate
  limit entirely).
  `notifyVendorTelegram(boothId, orderNumber)` (a redundant vendor alert via
  merqo's shared Telegram bot) is entirely best-effort and wrapped in its own
  try/catch: it resolves the booth's `vendor_id`, looks up the order's
  `total_cents` for the message text (both via the service-role client — no
  vendor session exists in this customer-facing action), names the order by
  `vendorFacingOrderNumber` from `@/lib/daily-order-number`, given the order's `created_at` (the day's ticket number when the vendor has
  daily reset on, so the alert reads "#002" like the ticket and not the
  permanent "#0847"; the same helper `notifyPrintkit` labels with), then calls
  `@/lib/merqo/customer-notify`'s `notifyVendor(vendorId, message)` — a
  merqo outage or a vendor who never connected can never affect
  `placeOrder`'s own returned result. See
  `docs/superpowers/specs/2026-08-16-vendor-telegram-connect-design.md`
  (Phase A2 — supersedes QKit's own retired bot, formerly
  `docs/superpowers/specs/2026-08-16-telegram-order-alerts-design.md`).
  `notifyPrintkit(boothId, orderNumber, { requeue })`: only the dashboard's
  print action passes `requeue`, which sends a `failed` label to PrintKit's
  requeue endpoint (see `@/lib/printkit`). When that answers 404
  `order_not_found` and creating the job then succeeds, the label is new, so
  it is marked `queued` rather than reported as `retried`. It fires after
  vendor Start or confirmed payment — same best-effort,
  wrapped-in-its-own-try/catch contract.
  It prints nothing until the stored order is printable, and returns a
  `PrintOutcome` (queued, retried, printed, skipped or failed, with a reason) that only the
  dashboard's print action reads. It looks up the
  booth's `vendor_id` and `print_enabled`, skipping (no log) when
  printing isn't enabled for that booth — before doing the order lookup, so
  a disabled booth never pays for it. Otherwise it resolves the order's
  real `id` and its own stored `customer_name` (the `place_order` RPC output
  carries neither, only `order_number`/`booth_id`/`access_token` — migration
  `0075`; printing the order's own stored name, not a caller-supplied one,
  is what closes the same public-endpoint gap above from the print side),
  calls `@/lib/printkit/client`'s `createPrintJob` — with the label's own
  `orderNumber` rebased through `displayOrderNumber` (`@/lib/orders`) using
  the vendor's `board_settings.daily_order_number_reset` and the booth's
  baseline for the order's `created_at` (`baselineFor`, so an order keeps its number across any number of "Start new service" taps), same as the board/TV/customer
  status page, when that setting is on (2026-09-15 fix: it used to print the
  raw permanent number regardless, so a printed ticket's last digit could
  disagree with what everyone actually sees on screen — undermining a
  physical pickup-shelf-slot workflow keyed on that digit) — logging on a
  non-ok result, and on a successful job creation marks
  `orders.print_status = 'queued'` (migration `0081`) — conditioned on
  `print_status = 'not_required'` so a terminal status from PrintKit's own
  callback route landing first can never be overwritten back to `'queued'`
  — so the column doesn't lie about a job that's genuinely in progress for
  the whole window before that callback lands. Logs (doesn't discard) an
  update failure too. Every failure log is a fixed string, an error name,
  PrintKit's numeric status, or the database's error code for a failed status
  write, never the booth id, order number, or response text (CodeQL
  `js/log-injection`). Both functions are `export`ed so
  `order/[boothId]/[orderNumber]/finalize-paid-order.ts`'s `finalizePaidOrder`
  can fire the same two calls at claim time for a payment-required order
  (numbering + vendor notification are deferred to a successful claim
  there, not `placeOrder` time) without duplicating either function's logic.
  A failed vendor Telegram or print job is also recorded for the admin with
  `recordNotifyFailure`; a vendor who never connected, a plan without labels
  (`not_entitled`) and a deployment without PrintKit are not.
- `notify.test.ts` — `notifyPrintkit` run again for one order: PrintKit's 409
  ("a job already exists") is not logged as a failure and the guarded
  `print_status` write is still made; any other failure logs and writes
  nothing. A second block asserts no failure log carries a forged newline
  string from the booth id, order number, PrintKit response, or a thrown error.
- `actions.place-order.test.ts` — unit tests (RPC mocked) covering: the
  expired-code message mapping, a successful order, the action-level flood
  guard rejecting before `place_order` is ever called, fail-open behaviour
  when the limiter RPC itself errors, every known raise→message mapping via
  `it.each`, a malformed-RPC-output guard, rejection of a non-UUID
  idempotency key before any RPC call, a supplied `customerPhone` reaching
  `place_order` as `p_customer_phone`, and an omitted/blank/whitespace-only
  one instead sending `p_customer_phone: undefined` (cross-kit customer
  identity, migration `0075` — the "genuinely optional" contract at the
  action layer), a "vendor alert" block proving the redundant-channel
  contract explicitly (not just claiming it): calls `notifyVendor` with the
  booth's `vendor_id` and a message containing the order number/total,
  skips silently when the booth can't be resolved, and a `notifyVendor`
  rejection doesn't change `placeOrder`'s own returned result; and a
  regression proving placement never calls `createPrintJob` or changes
  `print_status`. Print eligibility and terminal-state guards are tested in
  `notify.test.ts`; confirmation and Start dispatch have their own action tests. It also covers the
  service-role call and its `42501` fallback, known keys only reaching the RPC,
  a replayed order (no alert, no event) and the wrong-code limits shared with
  `checkDiscountCode`.
- A line under the booth name says "Ready in about 5-10 min" before ordering
  (`loadMenuWaitLabel` in `@/lib/wait-estimate`). It is absent while the booth
  is closed or sold out, and whenever there is no time estimate to give.
- A "Popular" section comes first on a menu with enough items and recent
  orders (`loadPopularSales`, then `pickPopularIds`). Only the item ids reach
  the browser.
- `page.tsx` — `generateMetadata` titles the tab with the booth name ("Order" for unknown codes or RPC errors), sharing a React-cached `get_booth_for_order` call with `OrderEntryPage` (route entry, `revalidate=0`): renders the
  "Powered by merqo" line under the form when `showPoweredByMerqoForBooth`
  says the vendor is on Free (hidden on any failure); resolves the
  booth via `get_booth_for_order(p_short_code)` (public-safe — omits
  `cost_cents`/`short_code`), distinguishes a real RPC error (shows a
  retryable `ExpiredCode variant="error"`) from an unresolved code (hard
  `ExpiredCode`), computes open/closed state via `isBoothOpen`/
  `nextOpenLabel`, and renders the booth header, `RecentOrders`, a closed
  banner when applicable (with the booth's resolved social links, so a
  stranded customer can still reach the vendor — `get_booth_for_order`
  resolves booth-override-vs-vendor-default, migration `0053`), and
  `OrderForm`. Also parses `menu_categories` (migration `0066`, previously
  fetched by the RPC but dropped by this page's own Zod schema) via
  `parseMenuCategories` and passes it through to `OrderForm`.
  `loadPaysInPerson` reads the booth's `booths.payment` marker server-side
  (the public RPC does not expose it) through `@/lib/payment-marker`, and
  passes `paysInPerson` to `OrderForm`; any failure answers false. The outer
  container widens to `md:max-w-2xl` (2026-09-15) so `OrderForm`'s
  two-pane sidebar layout has room beside the item list on tablet/desktop;
  the header/hero-image/closed-banner block stays wrapped in its own
  `md:max-w-lg` so it doesn't stretch wide alongside the wider menu below.
  `loadBasketLimits` calls `booth_availability` (migration `0096`) for the
  items left in the booth's daily total and its per-order limit, either null
  when not set: zero left makes the page read "Sold out" and closes
  ordering. Both go to `OrderForm`, which stops a basket at them and prints
  the "Only N items left" note itself (`StockNotice`), from availability
  net of other baskets' holds, so it can never contradict "the last items are
  in other baskets". The total this page uses is the stock itself, with no
  basket hold taken off: the server cannot tell which hold is the visitor's
  own. Read
  separately from `get_booth_for_order` to leave that RPC's public-safe shape
  alone, and degraded to "no limits" on any failure, since the triggers are
  the real limits.
- `placeOrder` and `holdCart` use `rateLimitStrict` (fail closed on a limiter error); `ORDER_BUSY` from `place_order` (migration `0111`) maps to a wait-and-retry message.
- `hold-actions.ts` — `holdCart(boothId, lines)` places or renews the
  basket's hold (`hold_cart`, migration `0096`), under this browser's
  `qkit_order_sid` cookie, never a session the caller names, behind a per-IP guard and
  returns the availability the customer should see; `readAvailability` only
  reads, for the menu's periodic refresh. Both return null when the call
  could not be made, and the caller keeps what it was showing.
- `hold-actions.test.ts` — unit tests (RPC mocked): the hold and read calls,
  validation refusing before any RPC, the per-IP guard, null on error, the
  `42501` fallback, and a read that mints no cookie.
- `loading.tsx` — skeleton (heading bars from `Skeleton`, rows from `@merqo/ui`'s `ListSkeleton`) (title bar + 5 placeholder menu rows)
  shown while `page.tsx`'s server fetch resolves — the QR-scan hot path,
  where event-site network can be slow.

## Connectivity

Reached at `/o/<short_code>` from a booth's QR code. `page.tsx` renders
`OrderForm` (`@/components/order/order-form.tsx`), which imports and calls
this folder's `actions.ts#placeOrder` directly on submit; on success it
navigates to `/order/[boothId]/[orderNumber]?t=<accessToken>` for live status.
`placeOrder` also calls `@/lib/merqo/customer-notify`'s `notifyVendor` via its
own `notifyVendorTelegram` helper — merqo's shared bot resolves the vendor's
linked chat itself; a vendor connects that link once via merqo's own
`/profile` page, not through anything in this repo. Vendor Start and confirmed-payment actions call
`@/lib/printkit/client`'s `createPrintJob` via its own `notifyPrintkit`
helper, gated on the booth's `print_enabled` flag (`booths.print_enabled`)
— an order for a booth that hasn't opted into printing never fires this
call at all.

`notifyPrintkit` skips labels unless the booth's vendor has counter ops (`vendorHasCounterOps`), failing without raising so the customer's order is never affected.

## Parent

[o](../README.md)

`actions.ts` also exports `checkDiscountCode`, the checkout preview (it never reads the codes table directly; it also takes the cart lines and returns the discount label), and `placeOrder` forwards the optional `discountCode` to `qkit.place_order`.
