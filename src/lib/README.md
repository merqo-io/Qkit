# lib

Printing policy (2026-10-27): placement and payment claims never queue labels. Confirmed payments queue after the local payment mirror is written; non-payment orders queue after vendor Start. The helper rechecks current status and printing opt-in. Migration `0107` makes new printing-enabled non-payment orders wait for Start, including walk-ups. Customer arrival records `confirmed` fulfillment on these booths so Start stays available. PrintKit deduplicates by order UUID. See `docs/meta/2026-10-27-printing-stage-gate.md`.

## Purpose

Business rules, validation, database types and server/browser integration helpers
for QKit. Pure helpers accept data and clocks from callers and can be tested
without a DOM or database. Browser alerts, React icon rendering, Supabase clients
and cross-kit HTTP/RPC adapters retain their own platform dependencies.

## Contents

- `help/` - `feedback.ts` (Zod `helpFeedbackSchema`, `summarizeHelpFeedback`, a pure mapper from the `help_feedback_counts()` rows and the latest No comments, migration 0124) and `feedback-queries.ts` (`loadMyHelpVote`) for the help article "Was this helpful?" votes in `qkit.help_feedback` (migration 0122).
- `landing/showcase.ts` — `getShowcaseVendors()`: the admin-curated "Vendors on QKit" list (`{ name, logoUrl }[]`) from the anon `get_showcase_vendors` RPC through a cookie-less publishable-key client, Zod-parsed (bad rows dropped), cached an hour under the `showcase-vendors` tag, `[]` on any error. `landing/showcase.test.ts` covers parsing and the error paths.
- `page-metadata.ts` — `pageMetadata({ title, description? }, parent)` plus the `SITE_*` constants shared with the root layout. Next replaces `openGraph`/`twitter` per page, so each page builds its own share title and description here and carries the root share image over from the resolved `parent`. `page-metadata.test.ts` covers it.
- `landing-nav-user.ts` — `getLandingNavUser(user)`: the public nav's `NavUser`, named after the vendor's stall via `loadEntitlement()` and `toNavUser` from `@merqo/ui`; falls back to the auth-user name when the vendor read fails.
- `landing-nav-user.test.ts` — tests the business name, the no-vendor-row fallback, the failed-read fallback and the signed-out null.
- `load-card-theme.ts` — `loadCardTheme(supabase, vendorId)`: the board's card theme (`vendors.card_theme` through `effectiveCardTheme` and the vendor's plan), so a free vendor's customers get Clean; any read error also answers Clean. Only the theme name reaches the browser. Tests: `load-card-theme.test.ts`.
- `action-result.ts` — `ActionResult<T>` discriminated union plus the `ok(data?)` and `fail(error)` constructors; build Server Action results with these, never `{ success }` literals (import them, a `"use server"` file cannot re-export them)
  (`{success:true}&T | {success:false,error}`) returned by every Server Action.
- `stockkit-nudge.ts` — `nudgeStockkitSales(vendorId)`: after the response, POSTs
  `{ vendor_id }` to `{STOCKKIT_BASE_URL}/api/qkit/sales-sync` when an order
  becomes completed (customer scan, advance, auto-clear sweep), except test
  orders where the row is loaded. Does nothing if either env var is unset and
  never fails the caller: the sale itself travels through `merqo.kit_events`.
  Undone completions are not nudged. Tests: `stockkit-nudge.test.ts`.
- `allergen-icons.ts` — `ALLERGEN_ICONS: Record<AllergenTag, string>`, an
  emoji per `ALLERGEN_TAGS` value. Moved here 2026-09-01 (was
  `dashboard/booths/allergen-icons.ts`) once the customer-facing
  `components/allergen-badges.tsx`/`item-customizer.tsx` needed the same
  icon set — a shared `lib/` module rather than a dashboard-scoped one
  reaching across into `components/`. Rendering-only, no schema/data-model
  change.
- `brand.tsx` — `qkitBrandIcon(size)` binds the "Q" mark and `BRAND_KHAKI`/
  `BRAND_OAT` colours to the shared `brandIcon` for the `ImageResponse`-
  generated favicon/manifest/apple-touch icons.
- `nonce-prefixes.ts` — `NONCE_PREFIXES`: the shared default nonce prefixes
  plus the public pages (`/`, `/about`, `/legal`, `/offers`, `/order-history`),
  `/onboarding`, `/o` and `/order`, so the nonce CSP still covers every route;
  `e2e/csp.spec.ts` guards this. The proxy matcher regex is also now escaped correctly (`\\.`), so paths like `/foosvg` are no longer skipped.
- `with-logging.ts`: `withLogging(handler)` wraps a route handler and logs method, path, status, duration and request id, never query strings, headers or bodies. `with-logging.test.ts` covers it.
- `carousel.ts` — `nearestIndex(scrollLeft, boardWidth, count)`: clamped
  nearest-board-index calculation for a horizontally-scrolling carousel.
- `carousel.test.ts` — tests clamping and the non-positive-width edge case.
- `availability.ts` — what a customer can still add to a basket, parsed from
  `booth_availability` (migration `0096`): `parseAvailability`, `hasLimits`/
  `holdsApply`, `addBlock` + `addBlockMessage` (why one more of an item cannot
  go in: the item's stock, the booth's daily total, or the per-order limit,
  each told apart from "held in another basket"), and `fitCart` (cuts a basket
  to what is available, trimming from the end), and `minShortfalls`/
  `minUnreachable` (an item's `minOrderQty`: baskets below it, and minimums
  stock or limits make impossible). Items flagged
  `excludeFromBoothLimit` (collected by `boothLimitExcludedIds`) are passed to
  `addBlock`/`fitCart` and skip the booth's daily total, while the per-order
  limit and the item's own stock still apply. Display and courtesy only;
  `place_order` and the cap triggers are the real limits.
- `min-order-qty.ts` — `validateMinOrderQty`: rejects a menu-item minimum above 20, the item's sold-out limit or the booth's per-order limit before `saveMenuItems` writes.
- `availability.test.ts` — tests parsing, each block reason and its order of
  precedence, the messages, trimming and items excluded from the booth limit.
- `customer-name-storage.ts` — `loadCustomerName`/`saveCustomerName`: remembers the checkout name in `localStorage` (`qkit:customer-name`), best-effort for SSR and private mode. `customer-name-storage.test.ts` covers it.
- `cart-storage.ts` — `saveCart`/`loadCart`/`clearCart`: persists the
  in-progress customer cart to `sessionStorage` (keyed `qkit:cart:{boothId}`)
  as compact `ReorderLine`s, validated on read via `isValidLine`; best-effort
  (silently no-ops without `window` or on quota/private-mode errors).
- `cart-storage.test.ts` — tests save/load/clear round-tripping and malformed
  or missing storage.
- `powered-by.ts` — `showPoweredByMerqo(vendorId)` and
  `showPoweredByMerqoForBooth(boothId)`: server-only service-client reads that
  say whether the customer pages show the "Powered by merqo" line. True only
  for Free with no running Event Pass; a vendor with no entitlement row counts
  as Free; any read error hides the line.
- `powered-by.test.ts` — tests Free, no row, Starter, Pro, a running pass, a
  failed or thrown read, and the booth lookup.
- `pending-order.ts` — per-booth session replay key and canonical SHA-256 payload
  digest for recovering uncertain orders after reload, without plaintext customer
  details. Storage access failures are distinguished from corrupt metadata so
  initial ordering remains available with a keep-page-open warning.
- `pending-order.test.ts` — recovery metadata isolation, payload normalization,
  corrupt data rejection and unavailable storage regressions.
- `numbering-baselines.ts` — `NumberingBaselines` (`day`, plus `services`: one
  `{start, baseline}` per "Start new service" today) and `baselineFor(createdAt,
baselines)`: the one place that picks which baseline an order's display number
  ranks against, by when it was placed. It ranks from the latest restart at or
  before the order the same SGT day (restarts at #001), else from midnight, so
  an order keeps the number it showed however many restarts follow it; an
  earlier day's order gets none and shows its permanent number. Exact for any
  number of restarts, given the log in migration 0110. Client-safe, so the
  vendor board uses it (with `accumulateBaseline` and `emptyServices`) for
  realtime orders.
- `vendor-orders/` — filters, query builder and display helpers for the vendor Order History page (own README).
- `own-booth-numbering.ts` — `numberingStateForOwnBooths(ownBoothIds)`:
  `numberingStateByBooth` through the service client, for the dashboard pages
  (ids already read under RLS), because the user-session read of the restart
  log did not return its rows on prod. The state carries `degraded: true` when the
  restart log or booths could not be read, and the pages then show "Order
  numbers may be off. Refresh to retry." `ownBoothOrderNumber` is `vendorFacingOrderNumber` through the same client, for the away-from-board new-order toasts.
- `display-name.ts` — `formatDisplayName(name)`: first whitespace-delimited word, max 12 characters plus an ellipsis, `undefined` when blank; the only form of a customer name the public queue screen receives.
- `daily-order-number.ts` — `serviceStartsByBooth(client, boothIds)`: today's
  restart times from `booth_service_starts` (0110) plus `booths.cap_reset_at`,
  so it still works at the latest restart if the table is not applied or
  unreadable (that fallback logs the booth ids and error code).
  `numberingBaselines(client, boothId)`: the booth's `day` baseline (first
  `order_number` since SGT midnight) and one baseline per restart window, which
  `baselineFor` chooses between. `vendorFacingOrderNumber(client, vendorId,
boothId, orderNumber, createdAt?)`: the day's rank when the vendor has daily
  numbering on, the permanent number otherwise; reads the order's `created_at`
  itself when the caller has none, and shows the permanent number if that read
  fails. Shared by every server
  path that shows a single booth's ticket number (status page, TV display,
  printed label, Telegram alert), which each used to carry their own copy.
  `numberingStateByBooth(client, boothIds)` is the one read behind every
  caller: it returns `{ baselines, starts }` keyed by booth id (starts also
  covers a booth with no order yet), empty on failure. The order board uses it
  directly; `numberingBaselinesByBooth` is its baselines half, for the
  Completed page.
  Baselines use numeric comparison; a single-booth lookup uses the same
  batched read. They come from the `booth_first_order_numbers` RPC (migration
  0156), one row per booth and window; only when that function does not exist
  are today's orders read and ranked here instead.
- `daily-order-number.test.ts` — day and per-service baselines, none today, the
  restart log with its `cap_reset_at` fallback, `baselineFor` with 0 to 3
  restarts, an order at the restart instant, earlier days, bad input, the Start
  new service restart (001 after it, earlier numbers kept across two
  restarts, setting off), and
  `vendorFacingOrderNumber` with daily numbering on, off, unreadable settings,
  an unreadable order date and no order yet today; numeric baseline stability
  at the 9,999 boundary and across the API page cap.
- `cart.ts` — `cartKey(menuItemId, options)` (stable dedup key sorted by
  option group so selection order doesn't matter) and `cartTotal`.
- `cart.test.ts` — tests cart-key stability and total summation.
- `env.ts` — `publicEnv`: fail-fast validated `NEXT_PUBLIC_SUPABASE_URL`/
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, client-safe (no secrets), read via
  literal `process.env.NEXT_PUBLIC_*` so Next.js still inlines them at build.
- `hours-editor.ts` — pure state transitions behind the working-hours editor:
  `WEEKDAY_KEYS`, `DEFAULT_WINDOW`, `emptyWeek`, `dailyHours`, `weekFromDaily`,
  `dailyFromWeek` — the daily↔weekly conversions, kept out of the component so
  they're unit-testable without a DOM.
- `hours-editor.test.ts` — tests the daily/weekly conversion helpers.
- `hours.ts` — `BoothHours`/`DayWindow` types and `isBoothOpen`/
  `nextOpenLabel`: SGT wall-clock open/closed logic including overnight
  windows (`eveningCovers`/`morningCarry` carry a Fri 22:00–02:00 shift past
  midnight).
- `hours.test.ts` — tests daily/weekly/overnight open-closed logic and the
  "Opens …" label.
- `image-upload-adapter.ts` — `uploadQkitImage`: `@merqo/ui`'s `ImageUploader`
  `onUpload` backend — writes the already-resized blob to the `booth-images`
  Supabase Storage bucket at the path the component built
  (`${pathPrefix}/${uuid}.${ext}`, `pathPrefix` set to the vendor id at each
  call site) and resolves the public URL; throws on a storage error so
  `ImageUploader` surfaces it via its own `onError`. A plain function, not a
  factory — every call site's vendor id is already baked into `path` by the
  time `onUpload` runs, so there's nothing left to close over.
- `image-upload-adapter.test.ts` — tests a successful upload/public-URL
  round trip and that a storage error propagates as a rejection.
- `weak-password.ts` — `PASSWORD_REQUIREMENTS_HINT` (the single statement of password rules shown to users), `weakPasswordMessage({ reasons, message })` (friendly, rule-specific copy built from the `weak_password` reasons and message Supabase returns, with no hardcoded policy numbers), and `passwordErrorToast(error, fallback)` (the toast text: friendly if weak, a "choose a different one" line for `same_password`, else the caller's fallback). The reset password form passes a generic line; the profile form passes the server message.
- `weak-password.test.ts` — covers length with and without a number, parsed, full-message and unparseable character rules, pwned, several reasons, inference from the message alone, the generic fallback and `passwordErrorToast` returning the fallback for other errors.
- `legal-gate.ts` — `checkLegalAcceptance(email)` and its guard companion
  `requireCurrentLegalAcceptance(email)`. QKit owns no legal-acceptance
  record (merqo does), so checking currency is a bearer-authed
  `GET /api/merqo/legal-status` call, its result compared against
  `@merqo/ui`'s `LEGAL_VERSIONS` via `isLegalCurrent` and cached in the
  `legal_check_state` TTL table (5 min) — the same throttle pattern as
  merqo's `vendor_sync_state`, since the check runs on every gated dashboard
  render. **Fails closed**: a missing `MERQO_CUSTOMER_SECRET`, an unreachable
  merqo, a non-2xx, or a malformed body all resolve to "not current", which
  `requireCurrentLegalAcceptance` turns into a `redirect("/legal/accept")`.
  The one exception: when merqo gives no answer (unreachable, non-2xx or
  malformed body), a cached current acceptance under 24 hours old still stands.
  Wired into `requireVendor`/`requireEntitledVendor` (`supabase/`) and
  `dashboard/layout.tsx`.
- `legal-gate.test.ts` — covers the TTL cache short-circuit (no fetch within
  the window), the re-check-and-cache path, a stale/out-of-date accepted
  version, the outage exception on either side of 24 hours, and every
  fail-closed branch (network error, non-2xx, missing secret).
- `menu-csv.ts` — `menuItemsToCsv(items)`/`csvToMenuItems(text)`/
  `optionGroupsFromCsvChoices(choices)`/`pastedTextToCsv(text)` (tab-separated spreadsheet text or CSV to headed CSV): the qkit-side of the menu-manager's
  CSV bulk export/import (cells escaped by the shared `csvCell` after
  `spreadsheet-text.ts`'s stricter formula guard), 10 fixed columns —
  `name,description,price,cost,available,group_name,group_type,choice_label,choice_price,choice_code`
  (`choice_code` is the choice's short code on the order ticket, at most
  `OPTION_CODE_MAX` characters; it is last so a file exported before it
  existed still imports unchanged, and a blank cell leaves the choice printing
  in full)
  (`cost` added 2026-09-01, the item's own private `cost_cents`; the last 4
  customization columns added the same day; dollars not cents for
  spreadsheet readability; choice-level cost delta and allergens are
  deliberately excluded — both live behind "Advanced" in
  `option-groups-editor.tsx`, out of CSV scope per the design doc). A hand-
  rolled RFC4180-shaped encode/decode (quoted fields, embedded commas/
  quotes) rather than a new dependency; preserves LF, CRLF and CR newlines
  inside quoted fields. An item row has `name` filled; a choice row has
  `name` blank and `group_name`/`choice_label` filled, attached to the item
  row immediately above it (continuation rows) — consecutive choice rows
  sharing a `group_name` form one group, a `group_name` change starts a
  new group under the same item. `csvToMenuItems` always treats the first
  line as the header (skipped) and returns one `CsvMenuRow` (with a nested
  `choices: CsvChoiceRow[]`) per item row, via the shared `parseDollarField`
  helper (blank is valid/unset, negative or non-numeric is an error instead
  of a silent drop) for `price`/`cost`/`choice_price`. Every error string
  embeds its own real spreadsheet row number (header = row 1), computed
  once here rather than by the UI, so nesting choice rows under their item
  doesn't break a flat array-index-based row number. `optionGroupsFromCsvChoices`
  turns a flat `CsvChoiceRow[]` (errored rows skipped) into `OptionGroup[]`
  with fresh ids — `menu-manager.tsx`'s `commitImport` calls it only when a
  row has at least one valid choice, otherwise leaving a name-matched
  existing item's `option_groups` untouched. `pastedTextToMenuItems` parses spreadsheet paste and `limitImportRows` applies the plan item cap to new names. `menuCsvTemplate()` returns
  the same header plus two example item rows (one with a blank price and
  cost, one with both set), no example customization rows — a vendor with
  no items yet had no way to see the expected column format before this,
  since `menuItemsToCsv([])` is just a bare header line with nothing to
  copy from.
- `menu-csv.test.ts` — round-trip encode/decode (including a
  comma-containing description through the quoting path, cost alongside
  price, and continuation rows for a group's choices), header skipping,
  missing-name/invalid-or-negative-price/invalid-or-negative-cost row
  errors, blank-price-or-cost-is-not-an-error, the `available` default
  (true unless the cell is exactly `false`), empty/header-only input,
  choice-row attachment/grouping (consecutive same-`group_name` rows,
  a `group_name` change starting a new group, `group_type` any/one,
  missing-group-or-item-above errors, invalid choice price), and
  `optionGroupsFromCsvChoices`'s grouping/multiple-mapping/errored-row-
  skipping/fresh-id behavior. Confirms `menuCsvTemplate()`'s own output
  round-trips through `csvToMenuItems` with no error rows and no example
  customization rows.
- `menu-sections.ts` — `groupByCategory(items, categories)`: pure grouping
  of a booth's `menu_items` under its `menu_categories` (booth's own order),
  bucketing any missing/unmatched category id into "Other", always last, and
  dropping empty sections — used by `OrderForm` to render the customer menu
  grouped once a booth has 2+ non-empty sections. Both inputs were schema/
  type-only with no vendor UI to actually populate them until
  `dashboard/booths/menu-editor.tsx`'s section management/picker shipped
  (2026-09-02) — this function itself is unchanged.
- `menu-sections.test.ts` — tests category-order grouping, the Other bucket,
  empty-section dropping, and the no-categories-defined case.
- `nps.ts` — `npsBreakdown(scores)`: Net Promoter Score classification
  (promoters 9-10 / passives 7-8 / detractors 0-6) and the -100..100 score.
- `nps.test.ts` — tests the breakdown math and the empty-responses case.
- `ops-events.ts` — the `qkit.ops_events` failure log (migration `0108`,
  service-role only, 30-day purge). `recordOpsEvent(supabase, e)` inserts one
  `{vendorId, kind, ref, code}` row and never throws (logs
  `ops_events insert failed` plus an error code). `recordOrderIncident(kind,
orderId, code)` opens its own service client, resolves the vendor from the
  order's booth in QKit's own tables, and records nothing for a non-uuid or
  unknown order. `summarizeIncidents(supabase, vendorId, sinceHours = 72)`
  returns counts per kind (most frequent first) and the newest 10 rows, or
  `null` when the read fails. Kinds come from `@merqo/ui/contracts`; QKit
  writes only `webhook_rejected` and `action_error`. No PII: `ref` is an order
  id, `code` a short machine code or action name.
- `ops-events.test.ts` — insert shape, insert error and client throw both
  resolve, 64-char truncation, vendor resolution, grouping, the recent cap and
  newest-first order, and a failed read.
- `ops-notify-failures.ts`: `recordNotifyFailure(channel, {orderId?, boothId?,
vendorId?})` puts a failed message or print job in `ops_events` as
  `action_error` with code `notify_telegram_vendor`,
  `notify_telegram_customer`, `notify_push` or `notify_print`; `ref` is the
  order id, else the booth id. At most one row per booth, channel and hour
  (`rateLimit`). Written through `after()` in a request, so nobody waits for
  it, and never throws.
- `ops-notify-failures.test.ts`: row shape, the hourly limit, deferral, and a
  failing insert or lookup.
- `order-alerts.ts` — customer/vendor "order ready"/"new order" alerting:
  `isNotifySupported`/`notifyPermission`/`requestNotifyPermission`,
  `vibrateReady` (phone buzz on ready),
  `readyNotificationContent` (the ready popup's title, body and tag, shared
  with the server's web push so both coalesce into one popup),
  `fireReadyNotification`/`fireNewOrderNotification` (service-worker
  `showNotification` with a page-level `Notification` fallback),
  `isAudioSuspended`/`watchAudioState`/`resumeAudio` (for the dashboard's sound unlock),
  `unlockAudio` + `playReadyChime`/`playSound` (a shared, gesture-unlocked
  `AudioContext` playing one of eight square-wave presets — chime/bell/ding/
  horn/triple/pager/queue_call/alarm — via WebAudio oscillators). Audio unlock failures are contained
  so browser restrictions cannot interrupt a customer or vendor gesture. A context a later tap still cannot get running is closed and replaced.
- `order-alerts.test.ts` — tests permission gating, notification dispatch
  fallback, sound-preset scheduling and synchronous/rejected audio-resume
  failures against mocked WebAudio/Notification APIs.
- `payment-reference.ts` — `buildPaymentReference(shownNumber, createdAt)` makes the
  readable PayNow bank reference (`007-18DEC`: shown number plus SGT day, `^[A-Z0-9-]{1,25}$`, null
  when none is valid); `paymentReferenceForOrder` resolves the shown number via
  `resolveOrderDisplay`, or from the order's four-letter `pay_code` (`KTQD-18DEC`, assigned by `place_order`, migration 0151) while a payment-first order has no number; `isPayCode` and `PAY_CODE_ALPHABET` describe the code; `parseReferenceQuery` and
  `matchesReference` let History search find an order by that reference.
- `order-display.ts` — `resolveOrderDisplay(supabase, boothId, vendorId,
orderNumber)`: the customer-facing order number (daily-reset number when the
  vendor turned it on, else the real one). Shared by the order-status page and
  `savePushSubscription`.
- `orders.ts` — order-board core: `BOARD_ORDER_COLUMNS` (explicit column list
  excluding `access_token`), `TERMINAL_STATUSES`/`isTerminal`, `ADVANCE` (legal
  forward-status map + button label), `orderAgeTone`/`elapsedMinutes`/
  `elapsedLabel` (minutes, then hours, then days past two days),
  `overtakenOrderIds(orders, waitsForArrival)` (ids of in-progress orders that a later order from
  the same booth has already overtaken, compared on `created_at` and scoped per
  booth: the board badges these, since an order nobody marked while later ones
  went out leaves its customer waiting on a screen that never changes),
  `buildAdvancePatch` (fulfillment status and timestamp patch, without payment
  writes), `sortActiveOrders` (vendor-board display sort,
  status-agnostic by design — a bumped order leads, then every order by
  `created_at`; takes an `AgeSortOrder`, `"earliest"` default or `"latest"`),
  `ordersAheadOf` (the separate, status-aware kitchen-priority queue used
  for the customer-facing wait estimate), `estimateLabel`/`estimateRangeLabel`
  (point vs. range "X-Y min" customer wait-estimate labels — the range form
  is what the order-status page actually renders, on the theory that an
  unmet precise promise erodes trust more than an upfront-honest range),
  `queuePositionLabel` (the no-time-data fallback, "N orders ahead of you"),
  `ORDER_STAGES` + `orderStageIndex` (the customer page's four stages, Received, Preparing, Ready, Collected; Ready and Collected are separate so a collected order never reads as one still waiting, pending and confirmed both sit on Received, and a cancelled order is off the track at -1), `displayOrderNumber`
  (board_settings.daily_order_number_reset's display-only "position among
  today's orders" number — pure arithmetic on the immutable `order_number`/
  `created_at` relative to a caller-supplied baseline, never a live recount;
  zero-padded to 3 digits like a ticket counter ("003"), growing past that
  rather than truncating; falls back to the real number when there's no
  baseline, or when the rank would be non-positive because the order predates
  the baseline), `isStaleOrderView(createdAt, nowMs)` + `STALE_ORDER_VIEW_HOURS`
  (whether an order-status page is being viewed more than 12 hours after the
  order was placed, which is how a browser-restored URL from a repeat
  customer's earlier visit shows up; 12 hours rather than the SGT day boundary
  so a late-night order checked after midnight is not called stale),
  `ABANDONED_PAYMENT_MS` + `isAbandonedPayment(createdAt, nowMs)` (whether an
  unpaid QR order has waited past its 30-minute payment window),
  `paymentDeadline(createdAt)` (the end of that window as ISO 8601 UTC, taken
  from `created_at` so every call for one order agrees; sent to PayKit as a
  checkout's `expires_at`; null for an unreadable date),
  `awaitsPaymentCheck(status, paymentStatus)` (pure: a live order whose ticket offers Check payment), `needsPaymentReview(status, paymentStatus)` (pure: whether a
  still-`pending` order with an outstanding payment has no Start-now button
  because the vendor reviews it in PayKit — keyed on order state, not
  `order.source`, so a walk-up order gets it too), `splitTrailingDigit(orderNumber)` (pure
  string split into `{lead, last}` so a vendor's physical pickup-shelf-slot
  system, keyed off an order's last digit, can have that digit visually
  emphasized wherever the number is shown — `OrderCard`, the TV/queue
  display; `null` in, both fields empty out, for an order still awaiting a
  payment claim with no number assigned yet).
- `orders.test.ts` — tests status transitions, fulfillment-only patch-building,
  sorting, age/label formatting,
  `displayOrderNumber`'s baseline arithmetic, 3-digit padding/growth and
  real-number fallbacks, `splitTrailingDigit`'s lead/last split (including
  the single-character and `null` edge cases), and `needsPaymentReview`'s
  pending/payment-status matrix.
- `push/` — order-ready web push: subscription schema and push-host
  allowlist, the server-side sender, and the browser subscribe helper.
- `email/` — emailed order receipt: `resend.ts` (`sendEmail`, `emailAvailable`, a fetch call to Resend that never throws and skips when `RESEND_API_KEY` or `RESEND_FROM` is unset) and `order-receipt.ts` (`buildOrderReceiptEmail`, `escapeHtml`, `paymentLine`); the address is used for one send and never stored. See its own README.
- `loopkit/` — `earn-offer.ts`: `getEarnOffer`, the service-role RPC behind the order page's "Earn a stamp" link.
- `paykit/` — server-only HTTP client for PayKit's `/api/v1/*` checkout API
  (vendor config upsert + full read-back, checkout create/claim/unclaim/
  confirm/status); see its own README. Replaced the local PayNow QR builder
  and payment-method adapter registry that used to live at `payments/`
  (deleted in the PayKit cutover).
- `counter-ops.ts`, `vendorHasCounterOps(supabase, vendorId)` and
  `orderHasCounterOps(supabase, orderId)`: the server-side counter-ops check
  (customer TV display, PrintKit labels, order-ready push) for paths that run
  without the vendor's session. Reads the `vendor_entitlements` cache and
  answers false on a read error.
- `counter-ops.test.ts`, tiers, running/scheduled/ended passes, lapsed
  expiry, fail-closed read errors.
- `plan.ts`, the entitlement model: `Tier` (`free | starter | qkit`),
  `StoredEntitlement` (the cached merqo push), `resolveEntitlement(stored,
nowMs)` (effective tier, caps, Event Pass window, stats ranges and floor),
  `storedFromRow`, `canAddBooth`, `canAddMenuItem`, `canHaveOptionGroups`.
  The TS mirror of the SQL helpers in migration 0113; the founder flag, like the tier, reads false once `valid_until` has passed.
- `card-theme.ts`, `CARD_THEMES`, `cardThemeSchema` and
  `effectiveCardTheme(stored, entitled)`: the vendor's stored order-card skin
  and the Clean fallback the board renders when the plan lacks `cardThemes`.
  Tests: `card-theme.test.ts`.
- `plan.test.ts`, tier lapse, per-tier caps, Event Pass windows (scheduled,
  running, ended, boundaries) and the cap helpers.
- `plan.fixtures.ts`, `ENTITLEMENTS`, a resolved entitlement per tier for
  tests.
- `payment-marker.ts` — everything that reads or writes the `{kind}` marker
  on `booths.payment`: `paymentKindOf(data)` (the stored kind, or null),
  `expectsPayment(kind)` (false for null), and `paymentMarker(kind)` (what to
  store for a booth of that kind). It parses with `paymentMarkerSchema`.
  `stripe`, which SQL's check still allows and nothing ever stored, reads as
  no payment.
- `payment-marker.test.ts` — each kind read from a marker and from a full
  config, null for anything else (`stripe` included), and a round trip.
- `platform-settings.ts` — `PlatformSettingsConfig` type and
  `DEFAULT_PLATFORM_SETTINGS` (banner off): the fail-safe fallback when the
  `platform_settings` row can't be read, so a read failure never shows a
  stale/wrong banner to every visitor.
  `platformSettings(read)` remembers the last successful read for 30 seconds
  per server instance, so the root layout does not query on every page
  request; a failed read is not remembered. `forgetPlatformSettings()` drops
  it, called when an admin saves the banner.
- `platform-settings.test.ts` — reuse inside the window, a fresh read after
  it, the one-request fallback on a failed read, and forgetting.
- `printkit/` — server-only HTTP client for PrintKit's job-creation,
  location-registration and printer-status APIs; see its own README. Unlike
  `paykit/`, an unset `NEXT_PUBLIC_PRINTKIT_URL` has no fallback host — it
  fails closed rather than guessing a deployment.
- `qkit-printkit-auth.ts` — `printkitCallbackBearerOk`: constant-time bearer
  check against `PRINTKIT_CALLBACK_SECRET` for `POST
/api/printkit/print-status` — a plain shared secret, no `kit_slug:` prefix
  (mirrors `merqo-auth.ts`'s `bearerOk`, not `paykit/client.ts`'s outbound
  `qkit:<secret>` convention), since PrintKit has exactly one caller
  registered for this endpoint.
- `qkit-printkit-auth.test.ts` — tests the unset-secret, missing-header,
  mismatched-secret, and matching-secret cases.
- `qkit-paykit-auth.ts` — `paykitCallbackBearerOk`: constant-time bearer
  check against `PAYKIT_CALLBACK_SECRET` for `POST
/api/paykit/payment-status`. A plain shared secret with no `kit_slug:`
  prefix. Separate from `qkit-printkit-auth.ts` on purpose: each inbound
  route has its own secret.
- `qkit-paykit-auth.test.ts` — tests the unset, empty, missing-header,
  wrong-scheme, mismatched, different-length and matching cases, and that the
  PrintKit callback secret is not accepted.
- `request-origin.ts` — `requestOrigin()`: this app's own origin from the request's `host` header (or `x-forwarded-host`, only when it also passes the allowlist of localhost, `.merqo.io` and `.vercel.app`), `null` when neither does. Used for the order status page's QR address, as the `return_url` origin sent to PayKit, and for the `return_to` on the Go live card's PayKit link. Defaults to `http` for a localhost host with no `x-forwarded-proto`, `https` otherwise.
- `rate-limit.ts` — `clientIp(headers)` (best-effort, spoofable fairness key —
  not an authz signal) and `rateLimit(supabase, key, limit, windowSeconds)`,
  which calls the `check_rate_limit` RPC and fails OPEN (with a logged error)
  on limiter failure so a degraded limiter never blocks real customers.
- `rateLimitStrict` (same file) is the fail-CLOSED variant: a limiter error denies the call. Used by the anonymous order, hold and pay-page actions. `clientIp` trusts `x-vercel-forwarded-for`, then `x-real-ip`, then the last `x-forwarded-for` hop.
- `rateLimitReached` (same file) asks whether a bucket is full without counting
  a hit (`rate_limit_reached`, migration `0154`); it fails closed, except that a
  missing function reads as not full.
- `rateLimitState` and `rateLimitStrictState` (same file) are the look and the
  take that tell a full bucket (`full`) from a broken limiter (`error`).
- `rate-limit.test.ts` — tests the fail-open behavior and IP extraction.
- `order-session.ts` — `orderSessionId()`: reads or mints (and sets) the httpOnly,
  SameSite=Lax `qkit_order_sid` cookie (Secure in production), a server-made
  UUID that keys the per-browser order and discount-code rate limits (so
  customers behind one venue IP do not share a bucket) and the basket's stock
  hold. Server-minted; the per-IP cap bounds clients that forge or drop it.
  `peekOrderSessionId()` reads it without minting, for calls that must not set
  a cookie.
- `ordering-rpc.ts` — `serverOnlyRpc(call)`: runs `place_order`, `hold_cart` or
  `booth_availability` on the service-role client, and repeats it on the
  visitor's client only when Postgres answers `42501`, which is the state before
  migration `0154` is applied.
- `order-session.test.ts` — cookie created when absent, reused when valid,
  replaced when malformed.
- `realtime-orders.ts` — `parseRealtimeOrderEvent`/`applyRealtimeOrderEvent`:
  validates untrusted Supabase Realtime payloads via `orderRowSchema`, strips
  `access_token` before it reaches client state (Postgres replication
  broadcasts full rows regardless of REST column selection), and folds
  DELETE/INSERT/UPDATE events into the board's order list. INSERT and UPDATE upsert by id, recovering missed inserts and avoiding replay duplicates.
- `realtime-orders.test.ts` — tests payload validation (rejecting malformed
  events) and the fold logic for each event type.
- `go-to-pay.ts` — `goToPay(boothId, token)`: hard navigation to the order pay step so it renders (and calls `createCheckout`) once.
- `recent-orders.ts` — `getRecentOrders`/`getRecentOrdersForBooth`/
  `addRecentOrder`: customer order history in `localStorage`
  through the shared `readStored`/`writeStored`
  (`qkit:recent-orders`, capped at 10), since unauthenticated customers have no
  server-side link between a device and its orders. A payment-required order
  is recorded at placement with its access token and no `orderNumber` (it is
  numbered after payment); entries match on booth plus number or token, so
  recording one order twice keeps one entry. `noteDisplayNumber` records the
  number the status page showed for an order (the day's rank under daily
  numbering), so the list names it the way the customer last saw it; given
  the page's token it also fills in the `orderNumber` of an entry recorded
  before payment.
- `recent-orders.test.ts` — tests read/write validation, dedup-by-order (and
  by token for an order not yet numbered), and the MAX-10 cap.
- `reorder-handoff.ts` — `stashReorder`/`takeReorder`/`isValidLine`: one-shot
  `sessionStorage` handoff (`qkit:reorder:{boothId}`) from the status page or
  recent-orders list back into the booth menu; read-once (cleared immediately
  on read).
- `reorder-handoff.test.ts` — tests stash/take round-tripping, one-shot
  consumption, and line validation.
- `reorder.ts` — `reconcileReorder(lines, menuItems, remaining)`: rebuilds a
  past order's lines against the CURRENT menu (fresh name/price), drops lines
  whose item/options no longer exist or that are out of stock, merges
  duplicates by `cartKey`, and clamps quantities to live remaining stock.
- `reorder.test.ts` — tests reconciliation against removed items, changed
  options, unavailable items, and stock-capped quantities.
- `reviews.ts` — `summarizeReviews`/`groupReviewsByBooth`: aggregates
  customer order-feedback rows into a per-vendor rating distribution, average,
  and recent-comments list, split per booth.
- `reviews.test.ts` — tests distribution/average math and per-booth grouping.
- `sales-summary.ts` — `SalesSummaryV1` (the FROZEN, versioned, snake_case
  external contract returned by `/api/v1/sales/summary`), `toSalesSummaryV1`
  (maps the internal `StatsSummary`), `salesSummaryToCsv` (takes the full item
  list plus uncapped totals; ends with a `Total items` row).
- `sales-summary.test.ts` — tests the v1 mapping and CSV serialization
  (including cell-quoting of values containing commas/quotes/newlines).
- `download.ts` — `downloadBlob(blob, filename)`: saves a Blob through a transient anchor; the one place that creates and revokes the object URL (CSV exports, QR poster PNG).
- `download.test.ts` — tests the anchor click, filename and URL revoke.
- `setup-checklist.ts` — `deriveChecklist({ booth, hasOrders, flags })`: pure derivation of the dashboard setup checklist (six steps, five required) from the earliest booth, whether any order exists and the browser flags. A vendor with orders counts as live even when the booth is closed.
- `setup-checklist.test.ts` — each step's done rule, the skipped-payment and orders shortcuts, and the optional TV step.
- `setup-checklist-storage.ts` — try/catch localStorage reads and writes for the checklist flags (payment skipped and QR seen per booth, TV opened per vendor) and its Hide state.
- `setup-checklist-storage.test.ts` — per-booth keys and the per-vendor TV flag.
- `schemas.ts` — the Zod schema library for every form/action/JSONB boundary:
  `loginSchema`, `vendorSchema`, `menuItemFormSchema`/`menuItemSchema`,
  `optionGroupSchema`/`sanitizeOptionGroups`, `boothHoursSchema`/
  `parseBoothHours`, `paymentMarkerSchema` (the `{kind}` marker `booths.payment`
  stores: `pointer` or `paynow`. QKit keeps no rule about payee names, UENs,
  mobile numbers, links or QR images; PayKit validates those, in the one form
  that edits them. `boothFormSchema` carries the form's switch as
  `takes_payment`; `is_active` is optional, absent keeping the stored value), `placeOrderSchema`, `orderRowSchema`/
  `parseRealtimeOrderEvent`'s dependency, `parseOrderRef` (validates the
  boothId/orderNumber/token triple every customer order action receives),
  `parsePreClaimRef` (same shape minus `orderNumber`, for the pre-claim flow
  where a payment-required order has no number yet — `loadPreClaimContext`
  in `order/[boothId]/[orderNumber]/payment-actions.ts`),
  `feedbackSchema`, `supportMessageSchema`, `profileNameSchema`/
  `displayNameSchema`/`passwordChangeSchema`, `boardSettingsSchema` (now also
  `daily_order_number_reset: boolean` and `default_prep_minutes:
1-60|null`, migration 0062; `show_wait_estimate: boolean`, migration 0068;
  `customer_telegram_notify_enabled: z.boolean().default(true)`, 2026-08-16 —
  a vendor-side opt-out for `advanceOrder`'s customer Telegram "order ready"
  ping, `.default(true)` so every pre-existing `board_settings` row, which
  predates this key, keeps notifying exactly as before — no migration, this
  is a JSONB column key not a SQL column),
  `parseMenuItems`/`parseOrderItems`, `menuCategorySchema`/
  `menuCategoriesSchema`/`parseMenuCategories` (booth's ordered
  `{id, label}` menu sections, edited through the menu manager). `boothFormSchema` also carries `walkup_default: z.boolean()
.default(false)` (migration 0080, event-mode setup — makes the live board
  auto-open walk-up order entry for that booth) alongside
  `requires_arrival_confirm`. `boothFormSchema` no longer carries
  `menu_items` (2026-09-01, the menu-manager split) — that column is now
  owned exclusively by `menuItemsInputSchema` (`z.array(menuItemFormSchema)`),
  the input schema for `dashboard/booths/actions.ts`'s new `saveMenuItems`,
  so `saveBooth` never reads or writes it and the two actions can't clobber
  each other with stale client state.
- `schemas.test.ts` — the largest test file in `lib/`: validates every schema
  above, including the payment-config cross-field rules (xor of UEN/mobile,
  pointer requiring a link or QR) and the tolerant vs. strict read/write
  boundary distinction.
- `stats.ts` — `rangeStartMs(range, nowMs, floorMs)`/`RANGE_DAYS`: the start of a
  stats window (`"24h"` is 00:00 SGT yesterday, so Free and Starter see today
  and yesterday; longer ranges roll back whole days; never before the floor).
  `isRevenueOrder` marks money actually collected (not `pending`/`claimed`);
  revenue, AOV, the revenue series and per-item revenue use only those orders.
  `computeStats(orders, topN)`: the core stats/margin engine —
  revenue, AOV, cancellation/refund/fulfilment rates, per-item revenue/cost/
  profit aggregation (`topItems`, capped at 50, plus uncapped `itemTotals`),
  hourly and day×hour (SGT) buckets,
  `optionBreakdown`, `grossMargin` (only computed when at least one item
  carries a cost); also `windowSeries`/`waitSeries` (bucketed trend/wait-time
  series), `avgWaitSeconds`, `peakThroughput`, `pctChange`,
  `typicalPrepSeconds` (median placed-to-ready wait, leaving out cancelled
  orders and waits over `MAX_PREP_WAIT_SECONDS` = 1h as abandoned, so a few
  forgotten test orders cannot push it to hours), `estimateWaitSeconds`
  (typical prep × orders-ahead customer wait estimate, null below
  `minSample` usable waits; takes an optional
  `fallbackAvgSecondsPerOrder` — board_settings.default_prep_minutes × 60 —
  used only below that sample size, so a vendor's manual estimate never
  overrides real, trusted data), `currentPrepEstimate` (same threshold gate
  as `estimateWaitSeconds`, but returns the typical (median) prep time in
  minutes plus the usable-wait count/`minSample` instead of multiplying by orders-ahead —
  a vendor-facing "here's what's live right now" label for the Settings
  page, not part of any customer-facing wait calculation).
- `stats.test.ts` — tests `rangeStartMs` boundaries, bucketing, margin computation, refund detection,
  fulfilment-rate math, the trend/wait series against synthetic orders,
  `estimateWaitSeconds`'s fallback (used below the sample size, ignored once
  real data meets it, null when neither is available), and
  `currentPrepEstimate`'s below/at/custom-sample-size cases and its
  sample-met-but-no-usable-wait-data null case.
- `stock.ts` — `parseRemaining`/`remainingFor`: parses the
  `booth_remaining_stock` JSONB RPC result into a typed per-item remaining-
  count map (Postgres is authoritative and counts sales in the current service,
  the same window as the daily item limit; this just reports it to the cart UI).
- `stock.test.ts` — tests parsing of malformed/partial remaining-stock data.
- `stuck-orders.ts` — `statusSinceByOrder(orders, events)`: maps each order to
  when it entered its CURRENT status — the latest matching
  `order_status_events` row's `created_at` (migration 0078), or the order's
  own `created_at` when there's no event yet (an order that's never
  advanced past its initial placement, or a stale/mismatched latest event —
  `recordOrderStatusEvent`, `src/lib/audit.ts`, is best-effort and can
  silently fail). `findStuckOrders(orders, nowMs)`: non-terminal orders
  (`@/lib/orders`'s `isTerminal`) sitting past `STUCK_THRESHOLD_MS` (30 min)
  in their current status, longest-stuck first — the `/admin` overview's
  "Stuck orders" stat + list (`admin/stuck-orders-section.tsx`).
- `stuck-orders.test.ts` — tests the events-vs-created_at fallback
  (no events, a matching latest event, a mismatched/stale latest event, and
  events belonging to other orders) and threshold/terminal-status flagging
  across all four non-terminal statuses plus sort order.
- `supabase/` — the three Supabase client factories (browser/server/service-
  role) plus entitlement/user/vendor read helpers; see its own README.
- `db-types/` ([README](db-types/README.md)) — the `Database["qkit"]` shape split by table group (plus the CI-generated `generated.ts` and the `schema-compat.ts` drift check against it), composed
  back into `Database` in `types.ts`: `account-tables.ts` (vendors, admins,
  admin_audit, events, entitlements, platform_settings, legal state,
  feedback), `order-tables.ts` (booths, orders, status events, push
  subscriptions, service starts, ops_events) and `functions.ts` (RPC
  signatures). No barrel file; import the file you need or `@/lib/types`.
- `types.ts` — the hand-maintained mirror of the `qkit` Postgres schema: core
  domain types (`OrderStatus`, `OrderSource` — `"qr"` | `"walkup"`, migration
  0060, `PaymentKind`, `MenuItem`, `CartItem`,
  `OrderItem`, `BoardSettings`/`DEFAULT_BOARD_SETTINGS` — now also
  `daily_order_number_reset`/`default_prep_minutes`, migration 0062), and the
  full `Database["qkit"]` `Tables`/`Functions`/`Enums` shape (vendors, admins,
  admin_audit, events, vendor_entitlements, feedback,
  booths, now also `walkup_default:
boolean`, migration 0080 — orders, booth_item_sold —
  `vendor_telegram`/`telegram_link_tokens` from migration 0076 were dropped
  again in migration 0077, Phase A2's retirement of QKit's own Telegram bot;
  RPCs
  `next_order_number`, `booth_remaining_stock`, `booth_servable`,
  `check_rate_limit`, `place_order`, `place_walkup_order` (now with `p_paid`,
  migration 0061), `get_booth_for_order`, `regenerate_short_code`,
  `submit_feedback`, `apply_vendor_entitlement`, `gen_short_code`) plus derived
  row-type aliases (`Vendor`, `Order`, `BoardOrder` = `Order` minus
  `access_token`, `PlatformSettings`). Must be kept in sync with `supabase/migrations/` by hand (or
  via `supabase gen types typescript`).
- `tour-ids.ts` — `TOUR_IDS`/`TourId`/`tourIdSchema`: the allowlist for
  dashboard tourIds, kept in its own zero-React module rather than
  `@/components/tour/tour-steps` (which pulls in `react-dom/server` for the
  orders tour's example badge markup) since `tour-actions.ts`'s
  `markTourSeen` — a `"use server"` action, a real HTTP endpoint callable
  with any argument regardless of what the UI sends — needs to `safeParse`
  a caller's `tourId` before ever using it as an object key. An unvalidated
  version let a caller inject an arbitrary key into `vendors.tours_seen`
  (a real CodeQL finding: remote property injection).
- `tour-ids.test.ts` — asserts every `TOUR_IDS` entry parses and an
  arbitrary string (including `"__proto__"`) is rejected.
- `modifier-groups.ts` — pure helpers for the booth modifier group library (`booths.modifier_groups`): `expandLinkedGroups` refreshes every inline copy carrying a `shared_id`, `linkGroup`, `unlinkGroup`, `usageCount`, `removeLibraryGroup`, `promoteToLibrary` and `hasDuplicateGroupLabels`. Unit-tested; no I/O.
- `ticket.ts` — what the order ticket prints, kept pure so it is unit-tested
  apart from the card: `buildOptionCodes(menuItems)` (a booth's short codes
  keyed by item, group and choice label, since an order stores labels),
  `ticketOptions(item, codes)` (code where set, full choice otherwise, group
  prefixed when two would read the same), `suggestOptionCode(label)`
  (initials, offered as a placeholder and never applied), and
  `ticketAttention(...)` (the single most urgent flag for a ticket, or
  null; includes `print_stuck` for a label queued over `PRINT_STUCK_MS`). `OPTION_CODE_MAX` bounds a code's length.
- `tz.ts` — Singapore-only wall-clock helpers built on cached
  `Intl.DateTimeFormat` instances: `sgtHour`/`sgtMinutes`/`sgtWeekday`,
  `WEEKDAY_ORDER`/`WEEKDAY_LABELS`, the weekday+time label `sgtWeekdayTime` (dates and times come from `@merqo/ui`: `formatDate`, `formatTime`, `formatDateTime`, `formatShortDate`, `<Timestamp>`), and `sgtStartOfDayIso` (built on `startOfSgDay`; the UTC
  instant for SGT midnight of a given moment — the query boundary for
  "today" in SGT, e.g. the daily order-number reset baseline and the
  completed-orders page's default "Today" filter) and `sgtYesterdayStartIso`
  (00:00 SGT the day before, the start of the Free and Starter history window) — always formats/computes
  in `Asia/Singapore`, never server UTC or the browser's tz, to stay
  hydration-safe.
- `tz.test.ts` — tests hour/weekday extraction, each display formatter
  against fixed ISO instants, `sgtStartOfDayIso`'s day-boundary rollover and `sgtYesterdayStartIso`.
- `utils.ts` — formatters (`cn` comes from `@merqo/ui/primitives`; the form
  classes `FORM_LABEL_CLASS` and `FORM_ERROR_CLASS` come from `@merqo/ui`),
  `MS_PER_HOUR`/`MS_PER_DAY` (money display and `centsToDollarString`
  come from `@merqo/ui`: "S$12.50"), `orderHasPricing`, `count` (pluralized noun),
  `formatOptions`, `menuItemActionLabel` (a menu item's add/customize button
  label — sold out / customize / add — shared by the customer order form and
  the vendor's walk-up order dialog).
- `utils.test.ts` — tests price formatting, dollar-string parsing edge cases,
  and pluralization.
- `admin-manifest.ts` — `defineAdmin` for the staff portal (sections and the three capabilities) and `LEGACY_ACTIONS`, the other names `admin_audit` holds.
- `admin-runner.ts` — `runAdminAction`, the one path for staff writes: access check, then the audit row.
- `admin-activity.ts` — `listActivity`: one page of `admin_audit`, filtered and paged in SQL, with names and links looked up and `detail` reduced to an allowlist; `null` when the read fails. Tested in `admin-activity.test.ts`.
- `admin-vendors.ts` — the reads behind the staff vendor list and vendor page: `listVendors` (search, status filter, urgency sort, paging, fleet figures), `loadVendor` (one vendor, read only; `activity` is null when only the activity read fails) and `loadFailed`. Tested in `admin-vendors.test.ts`.
- `admin/` — admin-only logic (access gate, fleet stats, vendor health, vendor names). See its own README.
- `booth/` — booth helpers (access and serve limits, short codes, colours, image paths). See its own README.
- `merqo/` — everything between QKit and merqo, the hub (route auth, metrics, plan requests, vendor status/activity/profile, support, notify calls). See its own README.

## Connectivity

`supabase/` provides the client factories (`createClient`/`createServerClient`/
`createServiceClient`) that every Server Action, Route Handler, and Server
Component in `src/app/` depends on for data access; `paykit/` provides the
HTTP client the customer checkout flow (order-status `page.tsx`,
`payment-actions.ts`) and the booth form (`dashboard/booths/actions.ts`,
which only reads which kind of payment the vendor has on file) both call
through. Pure helpers are unit-tested directly. Browser and server adapters use mocked
platform-boundary tests; Stryker covers its configured subset of `src/lib`, not
every module listed here.
`types.ts` is the DB type mirror imported almost everywhere for row shapes;
`schemas.ts` is the Zod boundary imported by every Server Action and form in
`src/app/` plus by `realtime-orders.ts` (which validates untrusted Realtime
payloads via `orderRowSchema`) and `reorder-handoff.ts`/`cart-storage.ts`
(which validate `sessionStorage` reads via `isValidLine`). `orders.ts`'s
`BOARD_ORDER_COLUMNS` is shared between the dashboard's server query and
`src/hooks/use-realtime-orders.ts`'s resync query so both stay in sync, and
`orderRowSchema` must carry every one of them (tested): a realtime row
replaces the board's copy whole.
`stats.ts` feeds `sales-summary.ts` (the frozen `/api/v1/sales/summary`
contract) and the admin/vendor stats dashboards. `stuck-orders.ts` feeds the
`/admin` overview's "Stuck orders" stat + `StuckOrdersSection` list. `plan.ts`'s `Entitlement`
feeds `booth-access.ts`'s serveability calculation, mirroring the
`booth_servable` SQL function in `supabase/migrations/`.

## Shared package note

`safe-redirect.ts` and `image-resize.ts` moved to `@merqo/ui` (v0.31.0) — both were duplicated across all five repos. Import `safeRedirectPath` and `resizeToWebp` from `@merqo/ui` instead. `image-upload-adapter.ts` stays local: the Storage bucket and object path are QKit's own.

## Replaced-avatar cleanup

`image-upload-adapter.ts` also exports `removeReplacedAvatar(url)`, a best-effort delete of an avatar image that is no longer referenced. `ImageUploader` writes every upload under a fresh random name, so without it each avatar change left the previous image in storage forever. It checks every public avatar bucket (`booth-images`, `vendor-images`, `vendor-avatars`), because all five merqo apps share one signed-in user and so one `avatar_url`, which may have been set from any of them. It uses `@merqo/ui`'s `storagePathFromPublicUrl`, so an OAuth provider picture (a Google profile photo) is never treated as ours to delete, and it never throws. Each bucket's owner-folder DELETE policy still bounds what a vendor can remove.

## Deferred-upload cleanup

The booth banner and menu photo uploaders run in `@merqo/ui`'s
`deferUpload` mode, so an image reaches storage only when its form saves.
Two helpers delete what a failed save uploaded:
`removeUnsavedImages(urls)` in `image-upload-adapter.ts` is the browser-side,
best-effort delete for failures before anything is written, and
`failedSaveUploadPaths(urls, vendorId)` in `booth-images.ts` is the
pure filter `saveBooth` uses server-side. The filter only ever returns
booth-images objects in the vendor's own folder, since the list comes from
the client. A payment QR image is uploaded in PayKit, not here.

## Parent

[src](../README.md)

## Review corrections (2026-10-07)

Menu CSV records preserve quoted LF, CRLF, and CR newlines on export/import.
Option statistics key group and choice as a tuple so different pairs cannot collide.
Restored carts recompute current option surcharges, including options on unpriced items.

The CSP source lists and the root layout theme props come from `@merqo/ui/security` and `@merqo/ui/next`.

The shared policy also allows the Vercel toolbar origin (`vercel.live`) outside production.

`utils.ts` also exports `isNil(value)`, the type guard for `null` or `undefined` used wherever the code checks a nullable column.

- Board settings gain `show_unpaid_border` (default true, migration 0128): blue border on open unpaid order cards, toggled in dashboard settings.

`discount.ts` holds the discount code Zod schema, `computeDiscountCents` (percent or fixed, clamped so a total never goes below zero), `describeDiscount` (also "Free: item" for the free_item kind), `previewLines` and `previewLinesSchema` (cart lines for `preview_discount`), `freeItemIssue` (a free item must be a priced item on the booth menu) and `expiryInstant` (end of the chosen Singapore day; the schema refuses a last day whose end has already passed). The database re-checks everything at order placement.

`orders.ts` also exports `MOVE_BACK` (the previous stage a card can step back to) and `overtakenOrderIds(orders, waitsForArrival)`, which ignores a bumped Ready or Completed order as the overtaker and never flags a pending order at a booth that waits for arrival. `ticket.ts`'s `ticketAttention` returns a headline, an optional subline and a `money`, `heads_up` or `problem` tone for the card's single attention band, including the Ready-too-long case.

`weak-password.ts` re-exports `weakPasswordMessage` from `@merqo/ui`; only `PASSWORD_REQUIREMENTS_HINT` and `passwordErrorToast` stay local.

- `use-active-section.ts` (client hook): which section heading is at the top of
  a menu as it scrolls, used by the customer menu tabs and the walk-up rail.
  Options cover holding a tapped section while a smooth scroll passes others.
  It reads again when the window is resized.
- `wait-estimate.ts` (server): the one wait calculation for the order status
  page (`readEstimateInputs`, `toEstimate`) and the customer menu
  (`loadMenuWaitLabel`, which puts every waiting order ahead and hides on any
  failed read or when the vendor turned estimates off).
- `deadline.ts`: `withDeadline`, a fallback for a read a page can do without
  when it fails or runs past 2.5s.
- `popular-items.ts`: pure `pickPopularIds` (three best sellers, with the menu
  and order thresholds) and `withPopularSection`. A dish the card would show as
  sold out, basket limits included, is never picked.
- `popular-sales.ts` (server): units sold per item over the newest 200 real,
  uncancelled orders of the last 30 days.
- `arrival-method.ts` (server): reads `booths.arrival_confirm_method` in its own query and recognizes the column being missing (migration 0159), so no page or save depends on it. A missing column reads as `tap`; any other failed read returns null, which no caller may treat as `tap`.
