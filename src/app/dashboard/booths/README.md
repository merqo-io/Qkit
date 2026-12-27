# Booth management

Vendor booth creation, editing, menus, QR posters and printing configuration.
All vendor writes use the session client and tenant RLS. Server actions validate
input and recheck plan entitlements; migration 0101 additionally enforces the
free-plan total-booth cap under concurrent writes.

## Entry points

- `loading.tsx`: Suspense skeleton mirroring this route's page layout, built from `src/components/skeletons/`.
- `page.tsx` lists booths (`page.dom.test.tsx` covers the no-booths empty state); `booth-list.tsx` supplies edit, QR (shows "QR code" in text on touch devices), copy-link (shows "Copy link" on touch devices) and
  a per-booth "Customer screen" button, the board header's own
  `CustomerScreenButton` (`../customer-screen-dialog.tsx`, `iconOnly` here), so
  both open the queue display the same way. The card's icon-only buttons name
  themselves in a hover tooltip. A booth beyond the plan's serve limit shows a
  visible "Over plan limit" explanation under its badge, with the live-booth
  count taken from the `maxBooths` prop (the plan's limit).
- `new/page.tsx` renders `BoothForm` (prefilled with the business name while the vendor has no booths) after the plan gate. `?mode=event`
  seeds walk-up mode for a new booth.
- `[boothId]/page.tsx` loads an owned booth, what the vendor has on file in
  PayKit, and booking status.
- `[boothId]/menu/` owns item and category editing through `MenuManager`.
- `booth-cap.ts` holds the open-booth cap checks; `menu-item-error.ts` words the
  message for an invalid menu item, numbered as the editor shows it
  (`menu-display-order.ts`, the grouping `MenuEditor` renders).
- `plan-patch.ts` holds what `saveBooth` writes for the plan-gated columns (the daily item limit and the print switch).
- `[boothId]/qr/` renders printable/downloadable posters and confirmed QR
  rotation. Rotating the code invalidates existing printed links.

## Editors and writes

`BoothForm` composes hours, order-flow, limits, payment, printing and pickup,
booking and social link editors. Each setting is a `SettingRow`
(`setting-row.tsx`): a short label with a tap-to-open hint on the left, its
control in one right-hand column. Name & photo, hours and social links, which
have no switch row, carry the same `Hint` beside their own label. Order flow holds arrival hold and walk-up
default; Limits holds the daily item limit and the per-order limit; Printing
holds PrintKit printing; Pickup holds the booth's own self-checkout pickup switch
(`booths.pickup_scan_enabled`, migration 0104, which gates the pickup QR on the
order-status page). It saves booth metadata through `saveBooth`; a successful new
booth proceeds to menu setup, whose first save proceeds to the QR poster.

`MenuManager` handles CSV preview/import/export and saves items and categories
through `saveMenuItems` and `saveMenuCategories`. `MenuEditor` owns grouping,
item/section reorder, availability and duplication. Its pure ordering rules
live in `menu-order.ts`, its drag-and-drop wrappers in `menu-sortables.tsx`
and an item's price, cost, sold-out limit and section row in
`menu-item-fields.tsx`, which also holds the "Minimum per order" field
(`minOrderQty`, any plan; `saveMenuItems` rejects one above the item's stock or
the booth's per-order limit) and the "Counts toward booth limit" tick
(`excludeFromBoothLimit`, shown only with stock caps and a booth daily limit,
and stripped on save without stock caps); `OptionGroupsEditor`
owns choices, prices, costs and allergens. These are the exclusive application
write paths for menu columns; a booth-metadata save does not overwrite them.
Item and category writes are separate operations, so callers handle partial
success and retain retry availability: items go first, and categories are
written only once the items are accepted.

Menu writes (`saveMenuItems`, `saveModifierGroups`, `seedSampleMenu`) take the
`menu_revision` the editor loaded, not one read at save time, and return the new
one for the next save. A stale revision writes nothing: the editor keeps the
draft and offers "Reload latest" (`menu-conflict.ts`), so a sold-out set on the
board or another device is never undone.

`saveBooth` writes `is_active` only when it is sent. The form sends it on create;
a saved booth is opened and paused by `CloseBoothControl` alone. The open-booth
cap applies only to a booth going from closed to open.

`actions.ts` also exposes `saveModifierGroups` (writes `booths.modifier_groups` and the re-expanded `menu_items` in one update; `saveMenuItems` re-expands linked copies from the stored library too), `seedSampleMenu` (in `seed-sample-menu.ts`, kept out of `actions.ts` for its line cap: the one-tap Kopi/Teh/Milo starter menu: only on an empty menu, within the item cap, guarded on `menu_revision` so a double tap adds nothing twice), `toggleBoothActive`, `regenerateShortCode`,
`startNewService` (resets the daily item count through the
`start_new_service` RPC, migration 0106) and `deleteBooth`. Deleting a booth cascades to its orders; the editor requires an
explicit confirmation. `CloseBoothControl` uses a confirmation and three-second
hold to close an existing booth, with a reversible undo; reopening is immediate.

Payment details are entered in PayKit only. The Payment section
(`payment-section.tsx`) is a switch ("Take payment for orders at this booth"),
one read-only line naming what PayKit has on file (the kind and the vendor's
own name for it, never a UEN, mobile number or link), and one link to
PayKit's setup page, opened in a new tab (2026-10-16, so the booth form stays
open), still carrying this page as `return_to`. On a new booth (`isNewBooth`)
the link is replaced by a line saying to save first and set payment from the
Go live card on the booth's QR page, because there is no booth page to return to yet. The link's base is `NEXT_PUBLIC_PAYKIT_URL`, falling
back to `https://paykit.merqo.io`. With nothing on file the switch is off and locked and
the link reads "Set up payments in PayKit"; when PayKit cannot be reached the
switch shows the stored setting and is locked. `saveBooth` writes the booth's
payment-kind marker from the switch plus the kind PayKit reports at save time
(`paymentPatch` in `actions.ts`): off stores none, on stores PayKit's kind, on
with nothing on file stores none, and on with PayKit unreachable leaves the
marker as it was while the rest of the booth still saves. `qkit.place_order`
and `qkit.place_walkup_order` read that marker. Printing registration is best effort after a
successful booth save/delete (retried once on no answer or a 5xx; the printer
status route also registers a print-enabled booth PrintKit does not know), and nothing from PrintKit's answer is stored on
the booth (`booths.printkit_location_id` is an unused column). The Printing
section is a switch, a status badge and one link. The link's address is the
`manage_url` PrintKit sends with the status, so QKit builds no PrintKit path
and carries no printer advice; both live in PrintKit. A booth not yet saved
with printing on shows a save-first hint in place of the status and link,
because PrintKit has no active location for it until then. With printing off,
a saved booth shows "Open PrintKit", linking only the origin of the
`manage_url` PrintKit sent (PrintKit cannot honour the booth page while
printing is off). Every PrintKit and PayKit link opens in a new tab. `usePrinterStatus` polls QKit's authenticated
server route, which asks PrintKit; no integration secret reaches the browser.
A status is an operational hint, not payment confirmation or proof of delivery.

## Image lifecycle

Banner and menu images are previewed locally until Save. The browser
commits pending images, validates the resulting values and calls the action.

- An upload failure cleans up completed uploads and stops the save.
- An explicit save refusal cleans up uploads that no persisted record references.
- A payment QR image is uploaded in PayKit, not here. One uploaded here
  before that moved is still in `booth-images` and still named by PayKit's
  config, so `sweepUnsavedUploads` keeps reading PayKit and never deletes it.
- An uncertain transport failure retains uploads because the write may have
  committed. Entered values remain available for recovery.

`sweep-unsaved-uploads.ts` is a best-effort backstop for old unreferenced objects
in the vendor's own storage folder. It checks booth, avatar and PayKit references
and skips deletion when a required read fails. Successful saves schedule it
outside the critical response path.

## Verification

Colocated action tests cover ownership, validation, plan gates, integration
failures and image cleanup. DOM tests cover editing, CSV preview, customization,
QR confirmation, close/undo controls and printer-status states. SQL fixtures
cover database cap concurrency separately; mocked application tests do not
establish database enforcement or physical printer operation.

[Dashboard](../README.md)

## Order limits and the payment switch

Booth settings include a per-order item limit alongside the daily cap. A
booth's own payment-kind marker decides whether its switch opens on; what
PayKit holds is vendor-wide and never switches a booth on by itself, so a
booth saved with no payment stays payment-free. A new booth opens off. New
and existing booth forms share one loader (`vendorPaymentSetup`); booking and
payment-setup requests run concurrently. Menu CSV import/export also preserves
item and option short codes.

`actions.ts` passes grouped arguments to `syncPrintLocation` and `checkActiveBoothCap`; `menu-order.ts`'s `resolveItemDrop` takes the drag target as one object.

Booth creation, menu item and option-group caps follow the cached tier (free: 1 booth, 6 items, 3 option groups per item; the same caps are enforced by database triggers), and the printing toggle cannot be turned on when the plan has no counter ops, and says why; turning it off always works, in the UI and in `saveBooth`.

## Form and menu editor pieces

- `pickup-kiosk-link.tsx` — `PickupKioskLink({ boothId })`: the booth form's kiosk URL (`/order/{boothId}/pickup`) with "Open kiosk" and "Copy link", shown when the self-checkout pickup switch is on for a saved booth.
- `more-settings.tsx` — `MoreSettings`: the collapsed disclosure on the edit page that holds everything below the short top block.
- `use-payment-deep-link.ts` — `usePaymentDeepLink(isEdit, moreOpen, setOpen)`: opens More settings and scrolls to the Payment card when the page is reached with `#payment`.
- `printing-section.tsx`: its hint names the ticket's Start button, matching `ADVANCE` in `src/lib/orders.ts`.
- `booth-form.tsx` (Save booth and `menu-manager.tsx` Save menu use the shared `AsyncSubmitButton`) holds the `BoothForm` state and unsaved-changes guard. Create mode renders Name & photo, Hours & availability and an Order flow card holding only "Hold prep until arrival" (every other field is still held in state and submitted with its default). That toggle defaults on while the booth takes no payment (it follows `!takesPayment` until the vendor touches it); a saved booth always shows its stored value. Edit mode puts the Menu card directly under Name & photo in the left column of the top block, so it is editable without opening anything, and adds a "More settings" disclosure (collapsed, `aria-expanded`, content kept mounted but `hidden`) holding Order flow, Pickup, Social links, Limits, Payment and Printing as two columns (`data-settings-column`): `left` = Order flow, Pickup, Social links, `right` = Limits, Payment, Printing. Keep each column's cards in that order; a DOM test pins it. It opens on a native invalid event from a control inside it, or when `useBoothSave`'s `onInvalid` reports a Zod issue outside name, image, hours and open state. The danger zone stays outside it. On an existing booth, opening the page with `#payment` expands More settings and scrolls to the Payment card; the dashboard setup checklist links there.
  `use-arrival-hold.ts` owns the create-time default for "Hold prep until arrival". `use-booth-save.ts` owns `useBoothSave` (Zod parse, image commit,
  `saveBooth`, then `router.replace` with a 12 s hard-navigation fallback so a stalled next page never leaves "Saving..." stuck) and `useBoothDelete`. `use-booth-save.dom.test.tsx` tests the fallback. `booth-limits-section.tsx` renders the
  Limits card (daily item limit, per-order limit, Start new service with a one-line explainer, shown when a daily or per-item Sold-out limit is saved) and
  `booth-danger-zone.tsx` the delete confirmation.
- `seed-sample-menu.ts` — `seedSampleMenu(boothId)` server action behind the sample-menu button.
- `turn-on-booth-payment.ts` — `turnOnBoothPayment(boothId)`: one-tap Take payment on from the Go live card; writes the kind PayKit holds, refuses unless PayKit has usable details. `turn-on-booth-payment.test.ts` covers it.
- The `menu-manager.tsx` page heading keeps the `PageHeader` default bottom margin: `mb-0` cancels the `space-y-*` gap under it.
- `sample-menu-prompt.tsx` — `SampleMenuPrompt`: the "Start with a sample menu" button `menu-manager.tsx` shows while the menu is empty; calls `seedSampleMenu` and hands the saved items back. `sample-menu-prompt.dom.test.tsx` tests it. Its copy calls the seeded rows "sample items (drinks)", since booths sell more than food.
- `menu-paste-import.tsx` — `MenuPasteImport`: the "Paste from spreadsheet" panel in `menu-manager.tsx` (textarea, Preview items, Download template, Cancel). The pasted text lives in the manager so cancelling the preview keeps it. It parses with `pastedTextToMenuItems` (header aliases, currency prefixes, decimal-comma errors) and hands the rows to the manager's existing import preview, so confirming ("Add to menu") is the same synchronous path as the CSV file import. The preview warns when new items exceed the plan cap and confirm imports only up to it (`limitImportRows`); the server save enforces the same cap. `menu-manager.paste.dom.test.tsx` tests it.
- `menu-editor.tsx` holds the section and item layout and drag-and-drop; an empty menu shows the shared `EmptyState`. On a phone the item card header is two rows (grip plus visibility and kebab actions, then thumbnail beside name and description), price/cost/limit fields sit in a two-column grid with the section picker full width, controls grow to 44px on coarse pointers, and `MenuManager` pads the page bottom so the floating help button never covers the Save row. The CSV actions sit in their own row under the Menu title.
  `use-menu-mutations.ts` owns every item and category edit (add, remove with
  undo, duplicate, price, cost, stock, allergens, section rename).
  `menu-item-allergens.tsx` is its collapsible allergen section and
  `menu-item-row.tsx` renders one item card and `menu-section-group.tsx` the
  named sections and the "No section" group.
- Reusable modifier groups: `modifier-library-section.tsx` is the menu page's
  library section (list, edit, "Used by N items", delete with a confirm that
  states how many items it unlinks; open to every plan, the per-item cap applies on attach).
  `option-groups-editor.tsx` edits an item's groups (and the library entries,
  via `libraryMode`), `option-choice-row.tsx` is one choice row and
  `saved-group-controls.tsx` the "Add saved group" picker and the read-only
  Shared card (Edit for all, Unlink). `menu-manager.tsx` owns the library state,
  saves it with `saveModifierGroups` before the items, and re-expands linked
  item copies as the library is edited.

`close-booth-control.tsx` pauses a booth through the shared `ConfirmDialog` (`hideConfirm`, with the hold-to-pause button as its `body`). `menu-manager.tsx` exports its CSV with the shared `downloadCsv` and titles the page with the shared `PageHeader` (the CSV help tooltip sits in the title, the import and export buttons are its action). The booth picker in `../customer-screen-dialog.tsx` is the shared `RadioGroup` of pills for 2 to 5 booths and a `Select` from 6 (`BOOTH_PILLS_MAX`), and the booth chosen is remembered per device (`qkit:customer-screen-booth`) and preselected on reopen while it still exists. Its icon-only trigger shows the words "Customer screen" on touch screens.

The confirm dialog in `booth-danger-zone.tsx`, the row menu in `menu-item-row.tsx` (capped to the available height, scrolls) and the toggle groups in `option-groups-editor.tsx` use the `AlertDialog*`, `DropdownMenu*` and `ToggleGroup*` primitives from `@merqo/ui/primitives`.

On touch screens the section chevron and grip, the item grip and the working-hours time fields (the shared `Input type="time"`) grow to 44px. The Advanced and Customization expanders set `aria-expanded` and `aria-controls`.

In daily mode the working-hours editor (`working-hours-editor.tsx`) shows a dimmed "No limit" overlay on an empty time field (the native `--:-- --` text is made transparent and the overlay hides on focus), a one-line help text, a "Closes 2:00 AM the next day" note only when close is before open, and a low-weight text button for per-day hours.

`touch-info-tooltip.tsx` wraps the shared `InfoTooltip` and grows its hit area to 44px on coarse pointers (a padded pseudo-element, so the layout is unchanged). The item description in `menu-item-row.tsx` is an auto-growing `Textarea` that stays one line tall when short.

## Arrival method

`arrival-method-picker.tsx` shows under "Hold prep until arrival". `use-arrival-hold.ts` keeps a hold switched on automatically on `tap` and preselects the counter scan only when a vendor switches the hold on by hand on a booth that did not have it. The picker links to the QR page only once the counter scan is saved. `saveBooth` retries without the column when migration 0159 is missing and reports `scanNotSaved` if the vendor had chosen the scan.
`arrival-settings.tsx` is the switch and the picker together; `write-booth-row.ts` is the write that drops the column when it is missing.
