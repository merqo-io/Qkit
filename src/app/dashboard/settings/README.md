# settings

## Purpose

Lets a vendor tune how their live order board gets their attention and what
customers see while they wait: the amber/red aging thresholds, how long
staff have to undo a tap (stored, but no longer read by the board), how long an uncollected ready order sits before
auto-clearing, whether the customer Telegram "order ready" ping is on for
this vendor, the new-order sound, desktop notifications, whether order
numbers reset daily, whether a wait-time estimate shows at all, and a
backup prep-time estimate. Self-checkout pickup moved to each booth's edit
page on 2026-10-16 (`booths.pickup_scan_enabled`, migration 0104). Settings are
stored on the vendor's own row and
sync across devices. The "Connect Telegram" section that used to live here
(a one-time deep-link QR against QKit's own Telegram bot) was retired
2026-08-16 in favor of merqo's shared bot. A vendor connects once, from the
Telegram alerts card on QKit's Profile page (`../profile/`) or on merqo's own
`/profile` page; see
`docs/superpowers/specs/2026-08-16-vendor-telegram-connect-design.md`.

## Contents

- `loading.tsx`: Suspense skeleton mirroring this route's page layout, built from `src/components/skeletons/`.
- `actions.ts` — `updateBoardSettings(input)` server action: validates
  `input` against `boardSettingsPatchSchema`, confirms the caller is signed in,
  then atomically merges section-owned fields through `patch_board_settings`
  under the caller's vendor RLS policies and revalidates `/dashboard`.
- `updateCardTheme(theme)` in `actions.ts`: validates against `cardThemeSchema`,
  refuses Ticket and Receipt unless `resolveEntitlement(...).cardThemes`, and
  writes `vendors.card_theme` under the vendor's own RLS row.
- `card-theme-section.tsx` — the order card style picker (Clean, Ticket,
  Receipt), each option showing a mini card that reuses the board's
  `data-card-theme` skins and `ROOT_CLASS` so the preview matches the board,
  locked options included. Saves on tap; Ticket and Receipt show locked with a plans link for a
  vendor without `cardThemes`. Tests: `card-theme-section.dom.test.tsx`.
- `page.tsx` — `SettingsPage` server component. Calls `requireEntitledVendor()`,
  renders the header/back-button chrome, and passes `vendor.board_settings` as
  `initial` into `SettingsForm`. Also fetches the vendor's booth ids and its
  last 20 `completed` orders across all of them (same window size as
  `pollOrder`'s `RECENT_ORDER_LIMIT` in
  `src/app/order/[boothId]/[orderNumber]/status-actions.ts`, but combined
  across every booth rather than one — a vendor-wide approximation matching
  `default_prep_minutes`'s own vendor-wide granularity), reduces that through
  `currentPrepEstimate` (`@/lib/stats`), and passes the result as
  `prepEstimate`. `revalidate = 0` (always fresh).
- `settings-form.tsx` — `SettingsForm({ initial, prepEstimate })` client
  component, the actual UI. Every switch saves the moment it is flipped
  (`saveSwitch`, one key per call, flipped back if the save is refused), as
  the sound and notification choices do; the two Save buttons cover only the
  number fields, which have half-typed states worth holding back. Every (i) hint is an `InfoTooltip` with
  `trigger="tap"`: this form is filled in on iPads and phones, where a
  hover-only tooltip never opens. Each has its own accessible name ("About
  the amber threshold", not nine copies of "More about this setting"), worded
  so it does not contain the field's own label. The Notifications section's
  iPhone/iPad note is a `Hint` beside its switch, not `Section`'s `tooltip`
  (a hover tooltip rendered by `@merqo/ui`, which is exactly what its
  intended readers cannot open). Six `Section` cards (from `ticket-section.tsx`)
  split across `@merqo/ui`'s `TwoColumnSections` (`columnOne`/`columnTwo`
  props, each an independent `flex flex-col gap-5` stack side by side on
  `md`+ — the same shared component `../profile/profile-form.tsx` uses).
  Column rule, pinned by a DOM test: `columnOne` is the board itself ("Board
  timing", "Board display", "Order card style"); `columnTwo` is alerts and
  the customer side ("New-order sound", "Notifications", "Customer order
  screen"). The two stacks should end within about one card of each other on
  desktop; rebalance by hand when adding a section. Deliberately not a CSS
  grid: its row tracks size to the tallest cell in that row, leaving a gap
  over the shorter column's next card.
  Nor CSS multi-column `columns` (the layout before that), which packs
  tightly but lets a card's visual position drift from its actual reading
  order. Every field/switch across all four cards follows the same
  short-label-plus-(i) shape: a one- or two-word `Label`/caption next to an
  `InfoTooltip` (`@merqo/ui` — the shared (i)-trigger component every
  one-sentence-explanation spot in the app uses, also used by `Section`'s
  own header `tooltip` prop) carrying the one-sentence explanation, so no
  card leans on a long inline paragraph to explain a single control. "Board timing" holds "Turn amber
  after"/"Turn red after" (the aging/overdue minute thresholds),
  "Auto-clear after" (`ready_auto_clear_min`, 1-60min, blank/empty =
  `null` = the auto-clear sweep is off for that vendor entirely — see
  `sweepReadyOrders` in `src/app/dashboard/order-sweep-actions.ts`); "Cancel unaccepted orders after"
  (`pending_expire_min`, 5-240min, blank = `null` = off, a missing key reads as the
  default 30; only pending pay-at-counter QR orders expire, with cancel reason
  `expired`, via the SQL sweep); "Save timing" covers only its own fields. "New-order
  sound" is a `ToggleGroup` of `SOUND_OPTIONS` —
  chime/bell/ding/horn/triple/off — that previews via `playSound` on pick and
  saves immediately; "Notifications" is a `Switch` (its extra iOS/Android
  detail lives behind the `Section`'s own `tooltip` prop, next to the card
  title, rather than in the always-visible `description`) that unlocks audio
  - requests `Notification` permission via `@/lib/order-alerts` before saving
    `desktop_notify`, reverting on denial. `desktop_notify` (the account
    setting, synced across devices) and the browser's own permission are
    tracked separately (`permission` state, updated only by this component's
    own request calls, never re-read live) — when the switch is already on but
    this browser hasn't granted it (e.g. after syncing from another device),
    clicking the switch would just turn it off, so a standalone "Enable in
    this browser" button re-requests permission without touching the account
    setting. While that is the case the status beside the switch reads "On,
    but not on this device" in the warning colour instead of a green "On":
    the account setting stays on (it syncs to other devices and is never
    flipped off here), only this device is named as missing out. Below it
    (moved out of Board timing on 2026-10-16) a `Switch` labeled "Notify
    customers on Telegram when their order is ready" for
    `customer_telegram_notify_enabled`, saved the moment it is flipped —
    defaults checked (`?? true` on read, covering a legacy vendor row whose
    stored `board_settings` predates this key, same rationale as
    `boardSettingsSchema`'s own `.default(true)`); this is a vendor-side
    opt-out layered on the customer's own already-given consent (merqo's
    connect flow), not a re-ask — see `customerNotifyEnabled` in
    `src/app/dashboard/order-advance-actions.ts`. "Customer order screen" has three controls: a `Switch` labeled
    "Simple daily order number" for `daily_order_number_reset` (see
    `displayOrderNumber` in `@/lib/orders` — zero-padded to 3 digits, e.g.
    "#003"); a `Switch` labeled "Show wait-time estimate" for
    `show_wait_estimate` (default `true` — off means the status page always
    shows only the queue-position label, "N orders ahead of you", never a
    minute guess, regardless of how much real order history exists — see
    `pollOrder` in `status-actions.ts`); and a 1-60min "Backup prep
    time" `default_prep_minutes` number input, blank = null = "just show queue
    position" — used by the customer status page's wait estimate only when
    there are fewer than 10 usable finished orders among the last 20 (`estimateWaitSeconds` in
    `@/lib/stats`). The backup-prep-time input is `disabled` and its block
    dimmed (`opacity-50`) whenever `show_wait_estimate` is off, since it
    would have no effect on what the customer sees in that state. Directly
    under that input (when the estimate is on), `prepEstimate` renders
    either the live number this vendor's own recent orders would currently
    produce ("Live right now: ~N min per order…", meaning the backup isn't
    in use) or, below the sample-size threshold, a disclaimer naming
    whichever fallback a customer would actually see right now — "their
    queue position" if `default_prep_minutes` is blank, "this backup
    number" once one's set — so the field doesn't read as inert when
    there's nothing to back up yet. Each section calls `updateBoardSettings` independently through `useAsyncAction`
    and refreshes on success. It sends only its section-owned fields; the atomic
    database patch preserves fields saved by other tabs or devices.
- `settings-form.dom.test.tsx` — RTL/jsdom tests (no local `TooltipProvider`
  needed — the per-field info tooltips come from `@merqo/ui`'s
  `InfoTooltip`, which wraps itself internally — with a `prepEstimate` prop
  supplied on every render): rejects `overdue_min <=
aging_min` client-side without calling
  the action, saves valid thresholds (never `undo_seconds`), asks before
  leaving with an unsaved number field, and saves a changed
  `ready_auto_clear_min` value, previews+saves a sound pick, covers both
  notification-permission branches (granted saves and enables; denied
  reverts the switch and shows an error) plus the already-on-but-not-granted
  "Enable in this browser" path (re-requests permission without calling
  `updateBoardSettings`), hydration with a browser answer the server could
  not know (no recoverable error), and the customer-order-screen section (saves the
  daily-reset toggle, saves the show-wait-estimate toggle and confirms the
  backup-prep-time input disables while it's off, saves a configured backup
  prep time, saves `null` when it's cleared, rejects an out-of-1-60-range
  value without calling the action, and the three `prepEstimate` states:
  not-enough-history naming the
  queue-position fallback, naming the backup number once one's set, and (2026-08-16)
  the customer-notify toggle (renders checked by default and saves
  `customer_telegram_notify_enabled: false` the moment it is toggled
  off; still renders checked when `initial` is a legacy `BoardSettings`
  object with the key stripped out entirely, simulating a vendor row stored
  before this key existed, and sits in the Notifications card, not Board
  timing), the absence of any self-checkout pickup switch (now per booth),
  the "On, but not on this device" warning state, and the
  live-estimate line once enough history exists) — all with
  `updateBoardSettings`/`sonner`/`order-alerts` mocked.

## Connectivity

`page.tsx` is the route entry (`/dashboard/settings`), reached from the
dashboard nav; it fetches the vendor row via `requireEntitledVendor` and hands
it to `SettingsForm`. `SettingsForm` calls `actions.ts#updateBoardSettings`,
which validates a strict partial patch and calls the invoker `patch_board_settings`
RPC (migration 0096). Each section sends only its owned fields; the database
locks the vendor row, validates the merged timing constraints and merges the JSON,
so saves from stale tabs preserve other sections. Existing vendor RLS remains
the authorization boundary. Configured async form handlers also show transport
failures and keep entered values available for retry. The action revalidates the
`/dashboard` layout so the
order board (`src/app/dashboard`) and the customer status page
(`src/app/order/[boothId]/[orderNumber]`) pick up the new settings on next
render — `OrderCard` reads `agingMin`/`overdueMin`
(`undo_seconds` is stored but has no field and is not read: "Move back"
replaced the timed undo), the dashboard's realtime listener plays the chosen
sound / fires notifications, `daily_order_number_reset` feeds
`displayOrderNumber` on both the board and the status page,
`default_prep_minutes` feeds `pollOrder`'s fallback and
`show_wait_estimate` gates whether it returns a number at all
(`src/app/order/[boothId]/[orderNumber]/status-actions.ts`), and
`ready_auto_clear_min` gates the board's 30s `sweepReadyOrders` poll
(`realtime-order-board.tsx` in `src/app/dashboard`) — `null` (the field left
blank here) disables the sweep entirely for that vendor. Booths with self-checkout pickup (`pickup_scan_enabled`) are skipped by both the sweep and its countdown, since the customer's scan completes those orders.

`settings-form.tsx` and `board-timing-section.tsx` take `FORM_LABEL_CLASS` and `FORM_ERROR_CLASS` from `@merqo/ui`, and the sound picker uses the shared `ToggleGroup` from `@merqo/ui/primitives`.

## Parent

[dashboard](../README.md)

## Settings form pieces

- `board-timing-section.tsx` renders the order-board timing card (amber and
  red thresholds, ready auto-clear, unaccepted-order expiry) and its Save button.
- `settings-form.tsx` holds `useLeaveGuard`: it asks before leaving while a
  number field with its own Save button differs from the stored value.
  Switches and the sound save as they are picked, so they never ask.
- `desktop-notify-section.tsx` owns the desktop notification permission flow
  (`useDesktopNotifySection`) and its card.
- `save-board-settings-section.ts` validates and saves one group of board
  settings, shared by the Save buttons.
- `unpaid-orders-section.tsx` is the "Unpaid orders" card with the
  highlight switch (it used to sit inside Board timing).
- `backup-prep-help-text.tsx` is the help text under the default prep time,
  explaining the estimate from recent orders.

The "Board display" card (`board-display-section.tsx`, right after Board timing) holds a "Show a Ready column" `Switch` for `show_ready_column` (reads `?? false`), a "Show customer names on the Customer screen" `Switch` for `show_customer_name_on_display` (reads `?? false`) and a "Highlight unpaid orders" `Switch` for
`show_unpaid_border` (blue border on open unpaid cards; the says-paid wash is
never toggleable). It saves the moment it is flipped through `saveSwitch`, and
reads `?? true` so a vendor row without the key keeps the border.

`card-theme-section.tsx` renders each style option as a `ChoiceTile` that keeps `role="radio"` and `aria-checked`; `selected` is left unset so no `aria-pressed` is added to a radio.
