# hooks

## Purpose

Shared React hooks that factor out client-side stateful patterns (pending-flag
tracking, tab-aware polling, live clocks, Supabase Realtime subscriptions) that
would otherwise be duplicated across the vendor dashboard and the customer
order-status page.

## Contents

- `use-async-action.ts` — `useAsyncAction()` returns `{ pending, error, run, reset }`;
  a thin adapter over `@merqo/ui`'s `useAsyncAction`, which binds one action at
  hook-creation time. The adapter binds that fixed action to "call whatever
  closure you're given" (`(fn) => fn()`), so QKit's call sites keep their original
  per-call-dynamic-closure shape — `run(async () => { … })` per call, not one
  action bound up front — with zero changes needed. `run` still wraps the handler
  in `try/finally` so `pending` always resets even if the handler throws; `error`
  now surfaces the last rejection and `reset()` clears it.
  An optional `failureMessage` handles form transport failures with a concise
  toast and preserves retry availability; the default still propagates errors
  for callers with their own handling. Settings, profile and booth forms opt in.
  Also re-exports `navigatingAway()` from `@merqo/ui`, a promise that never resolves, used to
  keep `pending` true through a `router.push`/`router.replace` transition so a
  button doesn't flash re-enabled while the old page is still showing.
- `use-async-action.test.tsx` — RTL tests: pending resets on success, resets on a
  thrown/rejected handler, stays `true` while the handler is in flight, `error`
  stays `null` on success and is set (with `run` still re-throwing) on a
  rejection, and `reset()` clears a stale `error`.
- `leave-message.ts` — `UNSAVED_CHANGES_MESSAGE`, the confirm text the booth
  form and the menu manager pass to the shared `useLeaveGuard` from
  `@merqo/ui` (which replaced the local `useUnsavedChanges`). While a form is
  dirty it raises the browser's leave prompt on unload and asks before a click
  on a link to another page, on this site or another; `confirmLeave()` covers
  a button that navigates in code. The Back button is not covered.
- `leave-guard.dom.test.tsx` — `useLeaveGuard` with the QKit message: clean and
  dirty clicks, stay and leave, in-page links left alone, off-site links
  asked about, the code-navigation check, and the unload prompt only while
  dirty.
- `use-cart.ts` — `useCart()`: the basket both order forms build (the
  customer's page and the staff walk-up dialog). Returns `{ cart, setCart,
entries, items, add, increment, decrement }` (`add` takes an optional quantity): lines keyed by item plus
  chosen options (`cartKey`), a chosen option's price folded into its line,
  an unpriced item left unpriced. It knows nothing about stock or limits:
  each form asks its own "may one more be added?" before calling `add` or
  `increment`, because the two decide it differently and word a refusal
  differently. `setCart` is exposed for the wholesale cases (restoring a
  saved basket, trimming it when stock is taken, clearing it). The two forms
  each carried these mutations, line for line, before.
- `use-cart.test.tsx` — add, repeat add, options as separate lines, price
  folding, the unpriced case, increment, decrement to removal, an unknown
  key leaving the basket untouched, and a wholesale replace.
- `use-now.ts` — `useNow(intervalMs, enabled=true)`: client-only hook that
  re-renders every `intervalMs` with `Date.now()`, driving "time ago"/countdown
  UI; `enabled=false` stops the ticking (e.g. once an order reaches a terminal
  status). Returns `number | null`: `null` on the server and on the hydrating
  render, then the clock is set in an effect, so SSR'd elapsed labels can never
  mismatch on hydration (React #418). Consumers render a stable placeholder
  while it is `null`. Marked `"use client"`.
- `use-now.dom.test.tsx` — SSR renders `null` without calling `Date.now()`;
  the clock is set on mount and ticks per interval; `enabled=false` sets it
  once without ticking.
- `use-realtime-orders.ts` — `useRealtimeOrders(boothIds, initialOrders, onChange?, { retryUntilSynced?, onEvent? })`
  returns `{ orders, status, online, synced }` (`synced` turns true once a full read has landed; `onEvent` gets each live change as it arrives; with `retryUntilSynced` it keeps polling until then even while connected, for a caller with no server-read orders; `online` follows the browser's `online`/`offline` events; coming back online or the tab turning visible refetches the active orders like a reconnect does; `RealtimeStatus = "connecting" | "connected" |
"disconnected"`). Subscribes to a Supabase Realtime `postgres_changes` channel
  (`vendor-orders`, schema `qkit`, table `orders`, filtered to
  `booth_id=in.(...)`), validates every payload through
  `parseRealtimeOrderEvent` from `@/lib/realtime-orders` before applying it via
  `applyRealtimeOrderEvent`. While the channel is not connected, or after a read has failed or not settled for 60 seconds, and the page is visible, it refetches every 15 seconds, one read at a time, until the channel is up and a read has landed. A change whose payload does not parse is not applied; it leaves a read owed to the same poll, which only a read started after that change settles. The returned `oweRead` owes a read the same way; the board calls it after each change made on this device, so a ticket still updates if its live event is lost. A new `initialOrders` (from `router.refresh()`) adds or updates orders but never restores one that was deleted or refetched away. On every `SUBSCRIBED`, including initial connection, it refetches
  the active-order set with the same columns as the dashboard server query
  (`BOARD_ORDER_COLUMNS` from `@/lib/orders`) and merges by `id`, keeping
  whichever of {local, snapshot} has the newer `updated_at`. Keyset-paged snapshots
  remove missing stale active orders, preserve realtime changes made during the
  read, and keep terminal history for passed-over indicators.
  Surfaces `CHANNEL_ERROR`/`TIMED_OUT`/`CLOSED` as `"disconnected"` rather than
  failing silently. `onChange` gets the booth id of every insert or update, and
  `null` for a delete or after a resync.
- `use-cups-today.ts` — `useCupsToday(booths)` returns `{ withLiveCount,
refreshCups }`: keeps the board's per-booth "N/cap items" count current by
  re-reading `booth_cups_today` for a capped booth when `refreshCups(boothId)`
  is called (wired to `useRealtimeOrders`' `onChange`; `null` re-reads every
  capped booth). One request per booth in flight, plus at most one queued
  follow-up. A live count is tied to the booth object it was read against, so
  a `router.refresh()` (Start new service) brings back the server's count.
- `use-realtime-orders.test.tsx` — mocks `@/lib/supabase/client`'s `channel`/
  `from`/`removeChannel` to test: no subscribe with an empty booth list, first
  `SUBSCRIBED` recovers the hydration gap, an `INSERT` payload updates state, the fallback
  poll starts and stops with the channel, refreshed initial orders merge, a reconnect (`CLOSED` → `SUBSCRIBED`) triggers a resync that
  keeps the newer of {local, snapshot} per id, error statuses flip to
  `"disconnected"`, `online`/`offline` and tab-visible events refetch or flip `online`, a failed or hung refetch on a connected channel is retried until one lands (not while hidden), an unreadable change is left to the poll, and `onChange` reports the booth per change. `useCupsToday`
  is covered through the board's DOM tests.
- `use-booth-printers.ts` — `useBoothPrinters(boothIds)` returns each booth's
  printer view in the order asked, for the board header. It polls every 60
  seconds and on window focus (PrintKit's rate limit is shared with real print
  calls), keeps one read per booth in flight with a 15 second timeout, keeps
  answers by booth id, reads a newly added booth at once, and lets a failed read
  replace a good answer only once that answer is 150 seconds old.
- `use-booth-printers.dom.test.tsx` — the cadence, the kept answers, the timeout
  and the overlap guard.
- `use-printer-status.ts` — `readPrinterStatus(boothId, signal?)` fetches and
  parses one booth's status for both printer hooks. `usePrinterStatus(boothId)` returns a small view
  of this booth's printer as PrintKit reports it: `loading`, `unreachable`, `unconfigured` (QKit has no PrintKit address or
  secret),
  `none` (no printer set up), or `printer` with its name and whether it is
  online. `none` and `printer` also carry `manageUrl`, the PrintKit page for
  this booth's printer as PrintKit names it, or null. It polls (shared `usePolling`, also on window focus) QKit's own `/api/printkit/printer-status` route every 30
  seconds rather than calling PrintKit directly, because the PrintKit bearer
  secret must never reach the browser. It replaced a realtime presence
  subscription that only a Bluetooth bridge could ever feed: PrintKit now
  owns printer health for every kind of printer, including cloud and 4G
  printers that have no bridge at all.
  Its behaviour is covered from the outside, in
  `dashboard/booths/printing-section.dom.test.tsx`, since what matters is
  what a vendor sees on the booth page rather than the hook's own shape.

## Connectivity

- `use-realtime-orders.ts` imports `createClient` from `@/lib/supabase/client`,
  `parseRealtimeOrderEvent`/`applyRealtimeOrderEvent` from `@/lib/realtime-orders`,
  `BOARD_ORDER_COLUMNS` from `@/lib/orders`, and the `BoardOrder` type from
  `@/lib/types`. It is consumed by the vendor dashboard's realtime order board
  to keep the board in sync without a full page reload.
- `use-now.ts` has no app-specific dependencies; it is consumed by the
  customer-facing order-status and payment-tracking pages for live
  countdown/elapsed-time display. Periodic status checks use `usePolling` from
  `@merqo/ui`.
- `use-cart.ts` imports `cartKey`/`sumOptionDeltas` from `@/lib/cart`; it is
  consumed by `@/components/order/order-form.tsx` and the dashboard's
  `walkup-order-dialog.tsx`.
- `use-async-action.ts` re-exports (via a thin adapter) `useAsyncAction`/
  `navigatingAway` from `@merqo/ui`; it is consumed by dashboard and order-flow
  components that submit server actions from a button (menu editing, order
  status transitions, checkout) to derive their disabled/loading state.
- `use-printer-status.ts` calls QKit's own `/api/printkit/printer-status` route;
  consumed by `dashboard/booths/printing-section.tsx` and, through
  `use-booth-printers.ts`, `dashboard/board-printer-chip.tsx`.

## Parent

[src](../README.md)

Nullable checks in these hooks use `isNil` from `@/lib/utils`.
