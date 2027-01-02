# [orderNumber]

Printing policy (2026-10-27): placement and payment claims never queue labels. Confirmed payments queue after the local payment mirror is written; non-payment orders queue after vendor Start. The helper rechecks current status and printing opt-in. Migration `0107` makes new printing-enabled non-payment orders wait for Start, including walk-ups. Customer arrival records `confirmed` fulfillment on these booths so Start stays available. PrintKit deduplicates by order UUID. See `docs/meta/2026-10-27-printing-stage-gate.md`.

## Purpose

Live customer order-status page — the page a customer lands on right after
placing an order (and can return to via "recent orders"). A payment-required
order with `payment_status` still `"pending"` is redirected to `../pay`
instead of rendering here (that page owns the actual QR/link/image checkout
UI; this page can only see `"pending"` via a stale bookmark from before
`../pay` existed). Polls status and payment state, shows a claimed/confirmed
pay panel once a payment-required order is past that gate, offers one "Alert
me" pill (opening a sheet with browser and Telegram rows) while the order is
still waiting, and
surfaces a loyalty "earn a stamp" link once the order completes.

## Contents

- `collect-actions.ts` — `confirmCollection(boothId, orderNumber, token)`:
  the self-checkout pickup kiosk's server action (`../pickup/`). Token-gated
  and rate-limited like the other customer actions (20/60s per IP+booth — a
  busier limit than the payment actions since a kiosk can legitimately fire
  many scans in a shift). Refuses with "Self-checkout pickup is off for this
  booth." when the booth's `pickup_scan_enabled` is false or the booth is
  missing (checked before the order read). Distinguishes three non-error outcomes a `ready`
  order can already be in: `"Not ready yet."` (still `preparing`/etc.),
  `"Already collected."` (a double-scan, `status === "completed"`), and a
  successful `{ success: true, status: "completed", displayNumber }` (the
  number on the customer's ticket, from `vendorFacingOrderNumber`, so a
  daily-reset number where the vendor uses them) for the one legal
  transition — flips the order to `completed` via the same
  `buildAdvancePatch`/guarded-UPDATE/re-read-on-0-rows pattern
  `advanceOrder` (`src/app/dashboard/order-advance-actions.ts`) uses, then logs a
  `recordOrderStatusEvent` with `actor: null` (no authenticated user at an
  unattended kiosk, unlike every other caller of that function).
  A non-test order also nudges StockKit (`src/lib/stockkit-nudge.ts`).
- `collect-actions.test.ts` — unit tests for the ready/not-ready/already-
  completed/invalid-ref/rate-limited/switch-off branches, plus the update-race
  ("Order changed") and update-error paths.
- `earn-link.tsx` — `EarnLink({ orderId, vendorId, loopkitBaseUrl })` (async
  server component): asks `getEarnOffer` (`@/lib/loopkit/earn-offer`, a
  service-role RPC on LoopKit's `qkit_earn_offer`, failing closed to
  `{ enabled: false }`) whether the vendor offers stamps, and renders a stamp
  card (Card + full-width Button) linking to `loopkit/earn?order=<id>`
  only when enabled. The optional `reward_label`, `stamps_goal` and
  `stamps_per_order` fill in "8 stamps = Free kopi"; without them the copy is
  generic. No fallback host: with `NEXT_PUBLIC_LOOPKIT_URL` unset it renders
  nothing and asks nothing.
- `earn-link.dom.test.tsx` — RTL tests for `EarnLink`'s card variants (basic, unnamed,
  with goal and reward, goal without reward), the disabled branch, and the unset-URL case (no lookup, no link).
- `telegram-connect.tsx` — `TelegramConnect({ connected, boothId, orderNumber, token })` (server-renderable
  wrapper): renders the Telegram row of the alert sheet (a server-rendered element passed as a prop of the client poller).
  `page.tsx` reads merqo's connect status itself (`getCustomerConnectStatus`, `notify_ref` `` `qkit:${orderId}` ``) so the row and the alert pill share one lookup, and leaves the row out when merqo is unreachable (a merqo outage must
  never break this page, same fail-closed rule as `EarnLink`). It mints no token: merqo link tokens expire after 30 minutes, so the row links to `telegram/route.ts` instead.
- `telegram/route.ts` — `GET /order/:boothId/:orderNumber/telegram?t=<token>`: validates the ref, rate-limits (20/60s per token, 60/60s per IP), looks the order up with the service client, mints a fresh connect token on every tap and 303-redirects to its `https://t.me` deep link. A bad ref, rate limit, unknown order, ready/over order, failed mint or non-Telegram link all redirect back to the status page, never an error. `telegram/route.test.ts` covers each branch.
- `alert-pill-class.ts` — `ALERT_PILL_CLASS`, the pill look shared by the Alert me trigger, the browser row's Turn on button and the Telegram row's Connect button (a link that opens the route in a new tab).
- `telegram-connect.dom.test.tsx` — RTL tests for `TelegramConnect`'s
  route link + disclosure (no render-time mint) and connected branches.
- `telegram-row.tsx` — `TelegramRow` (client): the Telegram row. Renders its own Connect button, a link that opens the telegram route in a new tab (with a one-line disclosure preview; merqo's connect flow holds the actual consent copy) or shows a check, "Connected on Telegram" and "We'll message you when it's ready." instead of the connect link once connected. While not connected (and only while the sheet is open, since the row mounts with it) it calls `readTelegramConnected` on window focus/visibility and every 6s, at most 50 times (focus events respect the cap, one call in flight at a time, failures ignored), and stops once connected, calling `router.refresh()` at that moment so the server-fed alert pill reads "Alerts on". `telegram-status-actions.test.ts` covers the action.
- `telegram-row.dom.test.tsx` — RTL tests for connected vs not-connected and the focus refresh.
- `telegram-status-actions.ts` — `readTelegramConnected(boothId, orderNumber, token)`: token-gated, rate-limited (30/60s per token plus 60/60s per IP, booth read only after the order matches) server action over merqo's connect status; `null` when unknown or once the order is ready/over (merqo clears the link on the ready alert, so a later false is not shown).
- `telegram-tap-beacon.tsx` — `TelegramTapBeacon`: on arrival with `src=tg` it
  calls `recordReadyTap` once, then strips `src` from the URL so a reload does
  not recount. Runs in the browser so link previews and bots are not counted.
- `telegram-tap-beacon.dom.test.tsx` — fires once under StrictMode, strips the
  param, swallows a failed call.
- `tap-actions.ts` — `recordReadyTap(boothId, orderNumber, token)`: token-checked
  server action that bumps `tap_count` and sets `first_tapped_at` once on the
  existing `order_ready_notifications` row (no row, no-op).
- `tap-actions.test.ts` — increment, first tap kept, bad token, no order, no row.
- `push-actions.ts` — `savePushSubscription(boothId, orderNumber, token,
subscription)`: saves the customer's web push subscription for the
  order-ready alert (`src/lib/push/`). Token-gated and rate-limited like the
  other customer actions; refuses an order already ready or finished, a
  push endpoint off the allowlist, and a sixth browser per order. The
  notification text and link are computed server-side.
- `push-actions.test.ts` — unit tests for the save, bad ref, foreign host,
  rate limit, unknown order, not-waiting and per-order cap branches.
- `email-actions.ts` — `emailReceipt({ boothId, orderNumber, token, email })`: finds the order by its access token (any status except cancelled; not while its payment is still pending), builds the receipt with `buildOrderReceiptEmail` and sends it through Resend at once. The address is never stored or logged. Returns `{ ok: true }` or `{ ok: false, error: "invalid_email" | "not_found" | "unavailable" | "rate_limited" }`; rate-limited per client IP (5 per minute) and per order (5 per 10 minutes), never keyed on the token, never throws.
- `email-actions.test.ts` — unit tests for each outcome.
- `loading.tsx` — animated skeleton matching the real ticket's shadow/layout, Blocks are the shared `Skeleton` primitive.
  shown while `page.tsx`'s server reads resolve.
- `order-status-poller.tsx` — `OrderStatusPoller` client component: polls
  `pollOrder` every 5s (`usePolling`, paused once terminal), asking for the
  wait estimate on the first poll, then every 15s, on return to the tab and
  after a status change; the last estimate stays on screen between, and is
  removed after 3 failed asks in a row. Poll-only by design since Supabase realtime is unreliable on
  customer devices (Safari/iOS, in-app webviews). Two checks in a row that
  fail, or that the server cannot answer, show a "No connection. Last
  checked ..." notice until one succeeds, so the page never keeps promising
  a status it can no longer see. When the phone itself reports offline
  (`navigator.onLine` or the `offline` event) the notice reads "No connection.
  We'll update this page when you're back online." (polite live region, last
  status stays on screen); `online` polls
  immediately via `useReconnect` (a returning tab is `usePolling`'s own tick), and the next successful poll clears it.
  It also takes a `telegramConnected` boolean from `page.tsx` for the alert
  pill. `status === "pending"` can
  mean either of two independent gates (`requires_arrival_confirm`, or no
  printer connected — migration 0086), told apart by the `requiresArrivalConfirm`
  prop from `page.tsx`: with it on, a dedicated early-return branch shows no
  progress bar/badge chrome, just a "You're order #N. We start making it
  fresh once you're at the counter" message (the order number re-anchored in
  the sentence itself, not just the ticket header above — pickup-confusion
  mitigation from Manfred's first-event AAR) and a big "I'm here, start my
  order" button that calls `confirmArrival` (optimistic local
  `setStatus("preparing")` on success, an error toast on failure) — the
  customer stays on this branch until either they tap it or the next poll
  observes the vendor already started it some other way (e.g. the vendor's
  own board). With it off (print-gated pending only), a passive variant of
  the same branch shows the order number sentence with no button at all —
  only the vendor's own "Start now" tap can move the order on, since
  `confirmArrival` itself refuses when the booth doesn't require arrival
  confirmation (see `status-actions.ts` below). While that payment is still
  being checked (`awaitingPayment`), the arrival button is hidden and the line
  says the customer can tap "I'm here" after that. `PayPanel`'s
  `router.refresh()` on a payment change brings the new prop to the open page,
  so the button appears without a reload. Kitchen status and payment
  status advance
  independently (a vendor can mark an order preparing/ready before the
  customer pays), so an `awaitingPayment` prop (from `page.tsx`) overrides
  the confirmed/preparing/ready copy while the stall is still checking a
  payment the customer has sent — e.g. "The stall is still checking your
  payment. Stay close." — so the text never implies payment is settled
  when it isn't, and never asks again for a payment already made (an unpaid
  order is on `../pay`, not here). A `paymentSent` prop makes a cancelled
  order say how to get a refund when the customer had paid. A `cancelReason`
  prop (from `orders.cancel_reason`, refreshed with the page when a poll sees
  the status flip) swaps the cancelled copy for `expired` (not accepted in
  time), `no_show` (marked not collected) and `unpaid` (payment not
  completed); a vendor cancel or a missing reason keeps the generic copy, and
  a customer who sent payment still sees the refund line. Once past `pending`, renders the progress bar
  (`orderProgressIndex`/`ORDER_PROGRESS_SEGMENTS`), a prominent range-based
  wait estimate (`estimateRangeLabel`, e.g. "6-10 min" — a range rather than
  a precise countdown, since waiting-line research says an unmet precise
  promise erodes trust more than an upfront-honest range) that falls back to
  a queue-position label (`queuePositionLabel`, e.g. "2 orders ahead of
  you") instead of showing nothing when there isn't enough recent history
  for a time estimate yet (never shown once the order is preparing), an "Alert me when it's ready" opt-in that unlocks
  audio + requests `Notification` permission (once granted, now or on an
  earlier visit, it also subscribes to web push via `subscribeToPush` and
  `savePushSubscription`, so the ready alert reaches a locked phone), and on
  transition to `"ready"`
  fires a system notification (`fireReadyNotification`), plays a chime, or
  flashes the tab title if backgrounded. The ready-state copy repeats the
  order number ("Order #N ready, please collect now") instead of a generic
  "please collect your order now" — same pickup-confusion mitigation as the
  pending-state message above. It also tells the booth page's on-device
  recent-orders list (`noteDisplayNumber`, with the page's token) the number
  it is showing, which fills in the order number of an entry recorded before
  payment. It renders, top to bottom: the four-stage track (none when
  cancelled), the `StatusBox`, the connection notice, `paySlot` (the payment
  check's undo), the arrival button, the alert pill with "Or keep this page
  open, it updates by itself.", and the pickup slot when ready. While the
  arrival button is offered it is the only action, so the alert pill waits
  until the order starts.
- `order-status-copy.ts` — the status headlines and details, and the stale-connection notice.
- `order-status-parts.tsx` — `StageTrack`, `StatusBox` and `ConnectionNotice`, the poller's presentational pieces (the landing page's sample phone reuses the first two). `StatusBox` splits into "Now: In the queue / Making it" and "Ready in about" while an order waits or is being made; without a time estimate the second half is the queue position (none once it is being made). A payment still being checked on an order not yet started shows a headline instead. A collected or cancelled order lists its times ("Ordered", "Collected") with the full date, so an old ticket cannot pass as today's; cancelled also says how to get a refund.
- `order-ticket-parts.tsx` — the server-rendered pieces of the ticket (`OrderHeader`, `OrderLines` with `payTag`, `PickupQr`, `SocialFollow`, `OrderButton`).
- `placed-ago.tsx` — `PlacedAgo`: the "3 min ago" line in the header of a live order.
- `load-card-theme.ts` — `loadCardTheme(supabase, vendorId)`: the board's card theme (`vendors.card_theme` through `effectiveCardTheme` and the vendor's plan), so a free vendor's customers get Clean; any read error also answers Clean. Only the theme name reaches the browser.
- `receipt-email.tsx` — `ReceiptEmail`: the quiet "Email me a receipt" button at the foot of the order summary. It expands inline to a labelled email input with a Close (X) button (clears the address and error and returns focus to the opening button; disabled while sending), a Send receipt button and a consent line, validates with `receiptEmailSchema`, calls `emailReceipt`, then shows "Receipt sent" with a "Send to another email" button or a mapped error. Both live regions stay in layout. `page.tsx` renders it for every order that is not cancelled, only when `emailAvailable()` is true.
- `receipt-email.dom.test.tsx` — expand, close, validation, success, each server error and the sending state.
- `alert-sheet.tsx` — `AlertSheet`: the one "Alert me" pill and the bottom sheet it opens (This browser row, the server-built Telegram row passed as `telegramRow`, a "How alerts work · Privacy Policy" footer). The pill reads "Alerts on" once the browser channel is on or Telegram is connected (a `telegramConnected` boolean from `page.tsx`, since the row is a server child whose state the sheet cannot read), or "Sound only" (no check) when the browser blocked notifications but the chime is armed. The "How alerts work" button carries `aria-expanded` and `aria-controls`. The sheet carries no email row; email is a receipt, not an alert.
- `use-reconnect.ts` — `useReconnect(onReconnect, enabled)`: runs the callback on the window `online` event only (tab visibility is `usePolling`'s, so a return would otherwise poll twice), so `OrderStatusPoller` and `PayPanel` poll immediately after signal returns instead of waiting for the next tick.
- `use-ready-alert.ts` — `useReadyAlert`: popup, vibration, chime and title flash when the order turns ready.
- `order-status-poller.dom.test.tsx` — RTL tests covering the poll loop,
  status transitions, the ready-state alert/notification/title-flash paths,
  and the enable-alerts permission flow.
- `page.tsx` — `OrderStatusPage` (route entry, `revalidate=0`). Renders the
  "Powered by merqo" line for Free vendors (`showPoweredByMerqo`, hidden on any
  failure). A priced,
  page is one `ThemedTicket` (number, name, booth and time on top, the order
  below) followed by one order button: "Order more" (a link to the menu) while
  the order is live, and "Order this again" (the prefilled `ReorderButton`, or
  the menu link when there are no items) once it is collected, cancelled or
  stale. The tag by the total says "Paid", "Checking payment" or, for a priced
  live order with `payment_status = not_required` (the booth takes no payment
  through QKit), "Pay at counter"; cancelled and stale orders carry none.
  A completed or cancelled order's number is struck through. `resolveStaleView`
  (wrapping `isStaleOrderView` in `@/lib/orders`, kept out of the component body
  because reading the clock during render trips `react-hooks/purity`) flags a
  view of an order placed more than `STALE_ORDER_VIEW_HOURS` ago: a repeat
  customer's browser can restore an earlier visit's status URL, and the page
  then looks live while showing a number the stall is not calling (once the
  daily rank would be non-positive, `displayOrderNumber` returns the raw
  permanent `order_number`) for a row the vendor is not working on. Such a view
  renders an "This is an older order" block with the placed date and a link to
  `/order/{boothId}`, and skips the Telegram row. It otherwise
  validates
  `boothId`/`orderNumber`/the `?t=` access token, reads the order + booth in
  parallel via the **service client** (customers are unauthenticated; the
  token match is what authorizes the read, not RLS), distinguishes a real
  DB error (retryable error boundary) from a genuine 404 (`maybeSingle` →
  null), then redirects to `../pay?t=<token>` if `order.payment_status` is
  still `"pending"` (a stale-bookmark guard — `../pay` is the only place a
  payment-required order gets claimed now; this page never renders the
  QR/link/image checkout itself). Past that gate, gates the pay panel purely
  on the local `order.payment_status` mirror (`!== 'not_required'` and not
  cancelled — set by `qkit.place_order` at order-creation time from
  `booths.payment`'s `{kind}` marker); `PayPanel` itself only ever needs to
  show the claimed/confirmed states from here on. From that same `showPay`
  gate plus `order.payment_status !== 'confirmed'`, an
  `awaitingPayment` flag passed to `OrderStatusPoller` so its status copy
  never outruns the actual payment state, plus the booth's own
  `requires_arrival_confirm` column (now part of the same booth read) as a
  `requiresArrivalConfirm` prop, telling `OrderStatusPoller` which of the two
  reasons a `'pending'` order can show apart, and renders the ticket
  header (the number turns status-ready green once ready), then
  `OrderStatusPoller` (given `PayPanel` as `paySlot` when payment shows,
  `TelegramConnect` as `telegramRow`, gated on
  `!isTerminal(order.status) && order.status !== 'ready'` plus
  `booth?.vendor_id`, and the pickup QR as `pickupSlot`, which replaces the
  alert pill once ready; `pickupScan` makes the poller show a same-size blank placeholder instead when a poll flips to ready before the server slot is the QR), the itemized order, the email receipt link, then the resolved website and social links as icons in the
  last row of the ticket (`SocialLinksRow`, booth override else the vendor's shared default from
  `merqo.vendor_profile` via `getOrCreateVendorProfile` —
  `@/lib/merqo/vendor-profile` — degrading to booth-only links on any RPC
  error rather than breaking the page for a customer holding a valid, paid
  order link), then — only once `order.status === "completed"` (a
  mid-task feedback request is both more annoying and lower-quality than
  the same ask post-completion) — `FeedbackForm` and `EarnLink` under the
  order button. The big order-number heading is
  `order.order_number` by default, or (when the vendor's
  `board_settings.daily_order_number_reset` is on) a `displayOrderNumber`
  computed from a small extra read of that vendor's setting plus the booth's
  first order of the SGT day (`sgtStartOfDayIso`) — same display-only rule
  the vendor board applies, degrading silently to the real number on any
  read failure (decorative, never worth breaking the page over). `PayPanel`'s
  `orderRef` always stays the real, permanent number regardless — that one's
  for payment reconciliation, not display. The booth read also selects
  `pickup_scan_enabled` (per booth, migration 0104); once
  `order.status === "ready"` and that column is on, a `react-qr-code` QR
  encoding this same page's own URL renders under the status box
  ("Show this at the pickup counter") — a vendor opts a booth
  into this via the "Self-checkout pickup" switch (with it off, the same slot shows a "Show your number #N at the counter" line) on that booth's edit page, and a
  staff kiosk scans it into `../pickup`'s `confirmCollection`. The QR's
  origin comes from the request's own `host`/`x-forwarded-host` header
  (`resolveOrigin`), not an env var — `booth-qr-poster.tsx`'s design doc
  found `NEXT_PUBLIC_BASE_URL` unreliable, and this URL must resolve on a
  separate scanning device. Both headers are client-spoofable (same caution
  `clientIp` documents in `@/lib/rate-limit`), so `isAllowedHost` checks
  either against a `.merqo.io`/`.vercel.app`/localhost allowlist before it's
  trusted — `host` is preferred, `x-forwarded-host` only used as a fallback
  and only once it also passes the allowlist; neither matching degrades to
  the same hardcoded `https://qkit.example` placeholder. A basic check, not
  full trusted-proxy IP-range validation (a separate, bigger task).
- `page.dom.test.tsx` — RTL test rendering `OrderStatusPage` directly (same
  pattern as `src/app/dashboard/layout.dom.test.tsx`: an async Server
  Component page can be awaited and its returned tree rendered like any
  other component), with every nested async/side-effecting child
  (`OrderStatusPoller`, `EarnLink`, `next/dynamic`'s `PayPanel`) stubbed out
  so the test stays focused on `TelegramConnect`'s gating (renders while
  `status` is `pending`/`confirmed`/`preparing`, not once
  `ready`/`completed`/`cancelled`), the `../pay` redirect guard (fires
  only when `payment_status === "pending"`, `next/navigation`'s `redirect`
  mocked the same throw-to-abort way as `notFound`), the pickup QR
  (renders only when `status === "ready"` AND the mocked booth row's
  `pickup_scan_enabled` is `true`; the retired vendor-wide
  `board_settings` key is ignored), and `resolveOrigin`'s
  host allowlist (`react-qr-code` mocked to expose its `value` prop as a
  `data-value` attribute so a test can assert the exact URL embedded — a
  trusted `host` or `x-forwarded-host` is used verbatim, an untrusted one
  in either header degrades to the `https://qkit.example` placeholder
  instead of ever being embedded, `next/headers`' `headers` mocked
  per-test via a shared `headersMock`).
- `pay-panel.tsx` — `PayPanel({ boothId, orderNumber, token, initialStatus })`
  client component: polls `getPaymentStatus` every 5s until
  `confirmed`/`not_required`. Renders only the states reachable once
  `page.tsx`'s redirect guard has ruled out `"pending"`: `not_required` →
  nothing, `confirmed` → only a screen-reader "Payment confirmed" live region
  (the page draws the "Paid" tag), `claimed` → the same live region saying the
  booth is checking it, and a "Tapped by mistake? Undo" button (`unclaimPayment`) — any other status renders
  nothing rather than throwing, defensively. The customer pays on
  PayKit's own page, reached through `../pay`; nothing here claims. A failed
  check is ignored and keeps the last known state; `online` re-checks at once
  (`useReconnect`).
- `pay-panel.dom.test.tsx` — RTL tests for the claimed/undo/confirmed/
  not-required states.
- `finalize-paid-order.ts` — **not** a `"use server"` file (same reason as
  `src/app/o/[code]/notify.ts`). `finalizePaidOrder(order, payment)` is the
  order half of a payment: assign the number (`qkit.assign_order_number`,
  which returns an existing one), alert the vendor, write
  the `orders.payment_status` mirror, then print only for confirmed payment. Called by `loadPreClaimContext` here (the customer's return from
  PayKit's pay page) and by the PayKit callback route (`src/app/api/paykit/payment-status/route.ts`),
  usually for the same order at the same moment, so it is built to run twice:
  the vendor alert is sent only by the run the limiter allows
  (`paid-order-alert:<orderId>`, once per clock hour, the longest window the
  limiter's cleanup keeps), and the print job relies on
  PrintKit keeping one job per order. `writePaidMirror(supabase, orderId,
payment)` moves the mirror forward only (`claimed` never overwrites
  `confirmed`), sets `paid_at` on `confirmed`, and still records a screenshot
  when the order is already further along.
- `finalize-paid-order.test.ts` — the order of the steps, running twice in a
  row and at the same moment (one alert), a failed number assignment, each
  mirror rule, and the screenshot-only fallback.
- `loadPreClaimContext` and `unclaimPayment` use `rateLimitStrict` (fail closed); `getPaymentStatus` polling stays fail-open.
- `payment-actions.ts` — service-client server actions: `getPaymentStatus`
  (read-only poll of the local `orders.payment_status` mirror — cheaper than
  round-tripping PayKit every 5s; rate-limited per token, 30/60s — a holder
  of a valid token can't be brute-forced but could script polling past the
  page's own 5s cadence to amplify DB load), `loadPreClaimContext(boothId,
token, origin)` (the pay step for a payment-required order that has no
  `order_number` yet; rate-limited per `boothId:token`, 20/60s, because it
  makes a real outbound `createCheckout` call to PayKit on every invocation,
  so callers reach `../pay` with `goToPay`, a hard navigation, to keep it to
  one call per customer tap).
  It asks PayKit for a checkout with `returnUrl` (`<origin>/order/<booth>/
pay?t=<token>`), the booth name as `title` and `expiresAt` from
  `paymentDeadline(order.created_at)` (so every reload sends the same
  time), and answers `pay` (with
  PayKit's `pay_url`), `placed` (the order already has a number, or PayKit
  says the payment is claimed or confirmed, in which case it runs
  `reconcileOrder` itself, so a customer who returns before PayKit's
  callback still gets a number and a confirmed order is started; if that second
  lookup learns nothing, the order is numbered on the first answer with
  `finalizePaidOrder`), `cancelled`, `expired` (checked before any
  checkout is created, so an expired order mints no pay link) or
  `unavailable` (PayKit unreachable, refused the return address, gave no pay
  page, or numbering failed). A claimed order that never got its number is
  finished the same way. `origin` comes from `@/lib/request-origin`; PayKit
  compares it with the origin registered for QKit, so a spoofed host gets a
  refusal, not a redirect. The claim itself (screenshot and "I've paid") now
  happens on PayKit's page, so there is no `claimPayment`. `unclaimPayment` is unchanged (still `(boothId, orderNumber,
token)`, only ever runs post-claim when a number already exists): the
  "Tapped by mistake? Undo" companion, same rate-limit/lookup shape;
  finds the same PayKit transaction through `transactionIdForOrder` (`@/lib/paykit/transaction-for-order`, which looks it up by the order's id, and passes `paymentDeadline(created_at)` in case it has to create) — there's no
  stored transaction id — then calls `unclaimCheckout`, idempotent on
  already-`pending` and refusing to revert a `confirmed` transaction, which
  PayKit enforces itself and this mirrors with a fast local pre-check).
  PayKit is authoritative for whether the claim/unclaim itself succeeded; a
  failed local mirror write still reports success to the customer.
- `payment-actions.test.ts` — unit tests for `loadPreClaimContext` (the
  return address and title sent to PayKit, a long booth name cut to 120, each
  `unavailable` cause, a payment claimed or confirmed on PayKit reconciled and
  the order's number returned, a still unnumbered order numbered anyway, a failed
  numbering staying `unavailable`, the
  numbered, cancelled, expired and rate-limited branches), `unclaimPayment`
  and `getPaymentStatus`.
- `status-actions.ts` — `pollOrder(boothId, orderNumber, token,
includeEstimate)`: the poller's one server action, token-gated and
  rate-limited per token (90/60s). Returns `{ status, wait? }`, or `null` for
  an invalid or unknown order, a limited call or a failed read. It reads through
  the `customer_order_status` RPC (migration 0156); only when that function does
  not exist (`PGRST202`/`42883`) does it read the tables instead. If the RPC
  fails otherwise while asked for the estimate, it is called once more for the
  status alone. Both paths
  leave out active orders older than `STALE_ORDER_VIEW_HOURS`, so abandoned
  orders are not counted as ahead. `wait` is `{ seconds, ordersAhead }`, absent
  when not asked for and `null` when it could not be read (the status still
  comes back). `ordersAhead` comes from `ordersAheadOf`; `seconds` is `null`
  when the vendor's `board_settings.show_wait_estimate` is off, otherwise
  `estimateWaitSeconds` (typical prep time of the last 20 completed orders ×
  `ordersAhead`), falling back to `board_settings.default_prep_minutes` when
  history is too thin, and `null` when neither exists.
  `confirmArrival(boothId, orderNumber, token)`: the customer-
  triggered arrival confirmation — flips the order from `'pending'` to
  `'preparing'`, starting prep. Refuses outright when the booth's own
  `requires_arrival_confirm` is off (a fresh read, not just the client's own
  copy) — a 'pending' order there is print-gated instead (migration 0086),
  and only the vendor's own board "Start now" tap may move it on; the
  customer can't self-accept an order the vendor didn't opt to let them.
  Only an order with `payment_status` `confirmed` or `not_required` moves; the
  condition is part of the `UPDATE`'s own filter, so a payment un-confirmed
  during the tap cannot slip through. A `claimed` or `pending` payment gets the
  same "checking your payment" message the page shows. At an arrival booth the
  vendor confirms the payment first and the customer then taps "I'm here".
  Token-gated and rate-limited exactly like
  `unclaimPayment` in `payment-actions.ts` (10/60s per IP+booth — small
  sequential order numbers are easy to enumerate); on a 0-row update it
  re-reads the order to distinguish a harmless double-tap (already started,
  e.g. the vendor hit "Start now" first — reported as success) from a real
  failure (still pending, cancelled, or missing).
- `status-actions.test.ts` — unit tests for `pollOrder` through the RPC and
  through the table reads (invalid token, no matching order, rate-limit denial
  before any DB read, errors that do and do not fall back, the 12 hour cutoff,
  a failed estimate) and `confirmArrival`'s arrival-gate, payment-gate and
  idempotent-double-tap behavior.

## Connectivity

Reached at `/order/{boothId}/{orderNumber}?t=<accessToken>` — the URL
`placeOrder` (in `src/app/o/[code]/actions.ts`) returns on success, and the
link `RecentOrders`/`ReorderButton` construct for a past order. A
payment-required order still `"pending"` is redirected to `../pay?t=
<accessToken>` instead (that route sends the customer on to paykit's pay page).
Past that gate, `page.tsx` composes `OrderStatusPoller` (polls
`status-actions.ts`) and `PayPanel` (polls/mutates via `payment-actions.ts`)
— both bypass RLS via the service client since the customer is anonymous and
the per-order `access_token` is the sole authorization. `payment-actions.ts`
calls out to PayKit's checkout API (`@/lib/paykit/client`) for the claim/
unclaim transitions; `EarnLink` reads LoopKit's earn offer over a service-role RPC,
and `TelegramConnect` calls out to merqo's `customer-connect-token`
endpoint (`@/lib/merqo/customer-notify`) — the first kit → merqo HTTP
direction in this codebase. `collect-actions.ts`'s `confirmCollection` is
called from `../pickup/pickup-scanner.tsx`, the self-checkout pickup kiosk
— a separate, public entry point that shares this same directory's
`access_token`-gated trust model but not its route.

## Shared package note

The payment screenshot no longer passes through QKit. PayKit's pay page
resizes it in the browser, checks type and size, and stores it with the
transaction; QKit has no `resizeToWebp` call, no proof schema and no upload
action.

Push subscription actions are gated on the booth vendor's counter ops and fail quietly for the customer when the plan does not include them.

## Parent

[[boothId]](../README.md)

`confirmArrival` also stamps `orders.arrived_at` when it moves the order on, so the vendor board times the order from check-in.

The 30s "Placed N min ago" clock in `order-status-poller.tsx` runs on `usePolling`, so it rests while the tab is hidden and refreshes on return.

## Arrival

On a `tap` booth "I'm here, start my order" asks for confirmation before calling `confirmArrival`. On a `qr_scan` booth there is no button: the page says to scan the code at the counter, and that staff can check the customer in. If the method cannot be read (a failed read, not the missing column) there is no button either, and the wording holds for both methods.
