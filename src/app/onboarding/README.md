# onboarding

## Purpose

First-run vendor setup — collects the business name right after account creation,
before a vendor row exists, so a fresh sign-up has somewhere to land besides a
broken dashboard.

## Contents

- `actions.ts` — `createVendor(input)` server action: validates `input`
  (business name plus `boothType`) against `onboardingInputSchema`, requires a signed-in user, then inserts a bare
  `{ id: user.id }` row into `vendors` (the table has carried no `name`
  column since migration 0069). Treats Postgres unique-violation (`23505`,
  i.e. the row already exists) as success rather than an error, so a
  double-submit or back-nav retry is harmless. On both the fresh-insert and
  the already-exists path, seeds the chosen business name into the shared merqo
  vendor-profile table via `getOrCreateVendorProfile(supabase, user.id, name)`
  (`@/lib/merqo/vendor-profile`, idempotent). That call returns an existing
  profile unchanged, so when its name is still merqo's placeholder "My Stall"
  (the hub or another kit created the row first), `patchVendorProfile` replaces
  it with the typed name. A real name is shared by all kits and is kept. If
  either call fails, the action returns an error and seeds nothing. Only when
  its own insert created the row (not on `23505`) it calls `seedFirstBooth`;
  the unique key makes that atomic across concurrent submits. Returns
  `{ boothId }` (null when nothing was seeded).
- `seed-first-booth.ts` — `seedFirstBooth(supabase, vendorId, stallName, boothType)`:
  when the vendor has zero booths, creates one paused (`is_active: false`)
  booth named for the stall (pay at counter, "Hold prep until arrival" on) through `saveBooth` and writes the starter menu
  for the chosen booth type (`starterMenuItems(boothType)`, option groups included) through `saveMenuItems` (at menu revision 0, the new booth's default), so plan caps
  and RLS apply as in the normal flows. The vendor opens it from the Go live
  page. Returns the booth id, or null if the booth or menu write fails;
  never throws, so a failure leaves the vendor on the empty dashboard
  instead of blocking signup.
- `seed-first-booth.test.ts` — tests seeding, the zero-booth guard, retry
  idempotency and the failure fallbacks.
- `actions.test.ts` — tests `createVendor` including the seeding hand-off.
- `onboarding-form.tsx` — `OnboardingForm` client component (its submit is the shared `AsyncSubmitButton`): a The booth-name placeholder is a neutral example ("Sunny Corner"), not a food business.
  "Business name" input and a radio-card booth-type picker (drinks default;
  `react-hook-form` + `zodResolver(onboardingInputSchema)`) inside
  a `Ticket` card, styled as "Step 1 of 1". On submit calls `createVendor`
  then `router.replace` to the new booth's Go live page
  (`/dashboard/booths/[boothId]/qr`), or `/dashboard` when no booth was seeded (replace, not push, so Back can't
  return to onboarding) and awaits `navigatingAway()` to keep the pending
  state visible through the navigation.
- `page.tsx` — `OnboardingPage` (route entry, `revalidate=0`): redirects to
  `/login` if unauthenticated, to `/admin` if the user is an admin, to
  `/dashboard` if a vendor row already exists — otherwise renders
  `OnboardingForm`.
- `loading.tsx` — centred-card skeleton shown while the page awaits `getVendor` and `isAdmin`. Blocks are the shared `Skeleton` primitive.
- `loading.dom.test.tsx` — status role, accessible "Loading" label and the hidden decorative skeleton.

## Connectivity

Reached at `/onboarding`, typically right after sign-up (see the `(auth)`
route group). `onboarding-form.tsx` calls this folder's own
`actions.ts#createVendor`; the resulting `vendors` row is what
`page.tsx`'s own guard (and `requireEntitledVendor()` elsewhere) checks for
on every subsequent visit to gate dashboard access. A fresh vendor normally lands on
their seeded booth's Go live page; only when seeding fails do they reach
`/dashboard`'s own "No booths yet" empty state
(`dashboard/realtime-order-board.tsx`), where the "Set up for an event"
alternative to "Add your first booth" lives. Seeding reuses
`dashboard/booths/actions.ts` (`saveBooth`, `saveMenuItems`) and
`lib/booth/starter-templates.ts`.

## Parent

[app](../README.md)
