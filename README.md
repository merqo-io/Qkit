# QKit

Vendor booth ordering for the merqo platform. Vendors manage menus and live
orders; customers scan a booth QR, place an order, pay when required, and track
pickup status.

## Stack

Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4, shadcn/Radix,
React Hook Form, Zod, Supabase Auth/Postgres/Realtime, and the shared `@merqo/ui` (pinned at v0.93.0)
package. Use `package.json` and `pnpm-lock.yaml` for exact versions.
The app runs Next.js 16.4.6, which clears GHSA-mfr8-8qww-v76h.
CSV exports go through the shared `downloadCsv`/`csvCell`, and the recent-orders list uses the shared `readStored`/`writeStored`.
Every signed-in dashboard page and its `loading.tsx` sit in `@merqo/ui`'s `PageContainer`, at `full` for data and list pages (Orders, Booths, Codes, Insights, Help) or `form` for profile, settings, plan, feedback, order detail, menu, QR poster and single-booth forms, so both widths match and no page file carries a `max-w-*` class; `src/app/dashboard/page-width.test.ts` guards that. Loading states use the shared `Skeleton` primitive and `ListSkeleton` from `@merqo/ui`, and every vendor-facing control grows to a 44px hit area under `pointer-coarse`.

The shared UI dependency is pinned to a reviewed immutable Git commit. Its
exact archive identity is approved for package preparation in
`pnpm-workspace.yaml`; update that permission alongside the dependency and
lockfile when adopting a new shared UI revision. The current revision is the
commit `381d6f945b9ad84a2472f44a439d86cfd3e686ec` (`v0.93.0`), whose shared `Card` is flat (no shadow) and whose keyboard focus rings are the full `ring` colour at 2px, on top of `v0.92.0`, whose `VendorTelegramSection` shows Connected in its header and its buttons in a footer beside a red outline Disconnect, on top of `v0.91.0`, whose `VendorTelegramSection` (the Profile page's Telegram alerts) looks like the other profile cards and connects in a pop-up dialog, on top of `v0.87.0`, whose `AdminVendorPage` has a failed state for recent activity alone and offers wide panels (QKit keeps the default side layout), on top of `v0.86.0`, which carries the shared `AdminOverview` template and wider admin pages, on top of `v0.85.1`, which carries the Privacy Policy and Terms dated 2026-12-27 (backup disclosure and brand casing), on top of `v0.85.0`, whose `FestiveBackdrop` pattern also runs down both dashboard side margins on wide screens, on top of `v0.84.0`, whose legal check keeps a recently accepted vendor in (cached acceptance under 24 hours old) when merqo gives no answer, on top of `v0.83.0`, which adds the festive decorations (`FestiveStrip`, `FestiveBackdrop`, `FestiveLoginDecoration`, `FestiveMotif` and the account menu's `festiveSwitch`) shown on the dashboard and sign-in page during a festival run, on top of the `v0.76.0` additions: `PageContainer` (the `full` and `form` dashboard widths) and `findPageWidthViolations` (the page-width guard), since `v0.75.0` adds the `onDestroyed` tour-end callback to `DashboardTour`/`DashboardTours` (the dashboard tour wrapper uses it to refresh after the orders tour), and since `v0.74.0` its `Footer` reserves bottom space for `BackToTop` only when `reserveBackToTop` is passed (the landing page does), and which, since `v0.73.2`, carries the updated Privacy Policy (order receipts by email, Resend as a sub-processor) and, since `v0.73.1`, hides the decorative social icons from screen readers and supplies the shared `SocialLinksRow` (the social chips on the booth and order pages, themed and with a TikTok mark that follows the text colour), the `ScreenSizeControl` (the board and queue display text size from 50% to 200%, also the account menu Text size submenu; the queue display starts at 85% through its `defaultScale`), the `PageHeader` (the dashboard page titles, including Live orders, Menu, the booth forms and the User guide), `useLeaveGuard` (the unsaved-changes prompt), the `RadioGroup` behind the customer screen's booth picker, `SegmentedControl`, `StatTile card`, `ConfirmDialog` and `TierChip` that QKit now uses in place of local copies, on top of the User guide nav icon and `tierLabel` (the stored `qkit` tier reads "Pro") from `v0.41.0`. Since `v0.39.0` it has the `PricingLadder` the plan page renders.
Since `v0.34.2` it treats a Next.js `redirect()` from a server
action as navigation, so the dashboard's Sign out no longer flashes
"NEXT_REDIRECT". Since `v0.34.0` it has `DataCollectionNotice`, the PDPA
point-of-collection line the customer order form shows above its submit button
(`phoneOptional`, because the phone field can be left blank).
Since `v0.32.3`, `Section` title tooltips and default-mode `InfoTooltip`s open
on a tap as well as on hover and keyboard focus, and every info icon takes taps
through a 44px touch area on touch devices. That area comes from `@merqo/ui`
itself, not from this app's CSS. A long tooltip wraps inside the viewport.
Empty-list messages (no vendors, no menu items, no help requests and similar)
render the shared `EmptyState` from `@merqo/ui` at `size="compact"` instead of
hand-written dashed boxes.

QKit uses Supabase, **not** Protostar's better-auth/Drizzle data layer.
Database authorization is enforced through RLS and SQL privileges. Service-role
operations must remain server-only and explicitly constrain their target.

## Getting started

Use Node 24.22.1 or newer and the pnpm version declared in `package.json`.

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

Populate the template locally through your secret-management workflow. Never
commit environment files. Public Supabase values are inlined at build time;
rebuild after changing them.

| Configuration                                                                 | Purpose                                          |
| ----------------------------------------------------------------------------- | ------------------------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`            | Browser-safe Supabase connection                 |
| `SUPABASE_SECRET_KEY`                                                         | Server-only service-role access                  |
| `MERQO_BASE_URL`, `MERQO_CUSTOMER_SECRET`                                     | Shared legal acceptance and Telegram integration |
| `NEXT_PUBLIC_PAYKIT_URL`, `PAYKIT_KIT_SECRET`, `PAYKIT_CALLBACK_SECRET`       | Vendor payment configuration and checkout        |
| `NEXT_PUBLIC_PRINTKIT_URL`, `PRINTKIT_KIT_SECRET`, `PRINTKIT_CALLBACK_SECRET` | Optional printing integration                    |
| `STOCKKIT_BASE_URL`, `STOCKKIT_SYNC_SECRET`                                   | Optional StockKit nudge on order completion      |
| `QKIT_CRON_SECRET`                                                            | Guards the scheduled payment check               |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`          | Optional order-ready web push                    |

See [.env.example](.env.example) for the full configuration contract and
[deployment notes](docs/DEPLOY.md) for environment scoping. In particular,
`NEXT_PUBLIC_AUTH_COOKIE_DOMAIN` is Production-only; setting `.merqo.io` on a
preview hostname breaks authentication. Preview deployments use the staging
Supabase project, not production (see the deployment notes). Missing merqo legal configuration
prevents signed-in vendors from passing the legal-acceptance gate.
The `/legal/terms`, `/legal/privacy` and `/legal/accept` pages render `@merqo/ui`'s shared `LegalPage` and `AcceptTermsPage`.

## Database setup

QKit uses the `qkit` schema in a shared merqo Supabase project. Apply **all**
ordered migrations through the Supabase CLI; applying only
`0001_initial_schema.sql` does not create the current application database.
Review the target environment and [database documentation](supabase/README.md)
before applying changes. Do not reset or seed a production database as part of
routine development.

Local tests require Docker and a running local Supabase stack. The pgTAP suite
creates its own fixtures and rolls them back. It also covers the customer RPC
rate and unpaid-order caps from migration 0111; see
[supabase/tests/README.md](supabase/tests/README.md). Customer E2E tests additionally
need the CI auth bootstrap and coffee-cart seed; the vendor fulfillment E2E
also needs the `e2e-merqo-stub.sql` seed. Some shared merqo integration paths
require the sibling schema; see [E2E setup](e2e/README.md) and
[test documentation](test/README.md).

```bash
pnpm exec supabase start
pnpm exec supabase test db
```

Schema changes belong in a new migration, with the TypeScript DB contract in
`src/lib/types.ts` (and the split files in `src/lib/db-types/`) kept consistent;
compare against `supabase gen types typescript --local --schema qkit` output after
applying the migrations to a local stack. Historical migrations are required to rebuild
the schema and must not be deleted merely because a later migration replaces a
function.

## Main routes

| Route                                          | Audience           | Purpose                                                                                                                  |
| ---------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `/login`                                       | Vendor             | Sign-in and registration (weak passwords get rule-specific feedback and a requirements hint); `/register` redirects here |
| `/onboarding`                                  | Signed-in vendor   | Initial vendor setup                                                                                                     |
| `/dashboard`                                   | Vendor             | Realtime order board and walk-up orders                                                                                  |
| `/dashboard/booths`                            | Vendor             | Booth, menu, payment and printing configuration                                                                          |
| `/dashboard/stats`                             | Vendor             | Sales, service and review statistics (Free and Starter: today and yesterday only, so no wider-range hint)                |
| `/o/[code]`                                    | Customer           | Current short-QR menu and ordering entry point                                                                           |
| `/order/[boothId]`                             | Customer           | Legacy entry-point handling                                                                                              |
| `/order/[boothId]/pay?t=…`                     | Customer           | Token-authorized payment submission                                                                                      |
| `/order/[boothId]/[orderNumber]?t=…`           | Customer           | Token-authorized order tracking                                                                                          |
| `/order/[boothId]/display`                     | Public display     | Queue display                                                                                                            |
| `/order/[boothId]/pickup`                      | Pickup kiosk       | Collection scanner                                                                                                       |
| `/admin`                                       | QKit administrator | Vendor and platform administration                                                                                       |
| `/api/merqo/*`, `/api/printkit/*`, `/api/v1/*` | Integrations       | Independently authenticated endpoints                                                                                    |
| `/api/health`                                  | Public             | Uptime probe: 200 with `status` and `timestamp` only, no sign-in or database                                             |

The public landing page `/` ends with the "Try it" story and a closing section. The story's two-device shell is the shared `DeviceStory` from `@merqo/ui`; QKit keeps the screens, reducer and copy (see `src/components/landing/journey/README.md`).

## Payments and notifications

PayKit owns payment configuration and transactions. QKit stores a minimal booth
payment marker and an order payment-status mirror. A vendor enters payment
details in PayKit only: the booth form has a switch for whether that booth
takes payment, names what PayKit has on file, and links to PayKit's setup
page. QKit reads that configuration and never writes it. A vendor accepts or
declines a customer's payment in the board's Check payment pop-up, which shows
the screenshot and PayKit's warning and passes the decision to PayKit. Customer collection, vendor
pickup and fulfillment undo never confirm or reverse payment. Completed unpaid
orders retain an explicit payment-confirmation action. Payment actions inspect PayKit's returned
state before updating that mirror; a successful HTTP response alone does not
prove the requested transition occurred. merqo owns shared vendor profiles, legal
acceptance and Telegram connections (the Profile page can send a test message); PrintKit owns printer integration.

Booth, menu and payment images upload when the vendor saves. Profile avatars
upload on selection. Cleanup removes replaced or unreferenced uploads while
preserving images still referenced by the vendor's data.

## Verification

```bash
pnpm check          # formatting, ESLint, TypeScript
pnpm test           # unit/component tests; real-DB tests opt in separately
pnpm test:coverage  # v8 coverage across production source, including untested files
pnpm build          # production build
pnpm test:e2e       # Playwright; local Supabase required for order flows
pnpm test:mutation  # advisory mutation analysis of src/lib
bash .claude/ci-gates.sh deps
```

Coverage measures executed code, not security assurance. Mocked tests do not
replace pgTAP isolation tests or the real checkout lifecycle. Real-DB Vitest tests
require `RUN_DB_TESTS=1` plus explicitly supplied `QKIT_TEST_SUPABASE_URL` and
`QKIT_TEST_SUPABASE_SECRET_KEY` for an isolated test database; they never load an
application environment file. CI runs them in the `e2e (order lifecycle)` job
against its local stack; [test/README.md](test/README.md) has the local commands.

ESLint extends Next and SonarJS recommended rules. Unused TypeScript values,
inline comments in application code, and commented-out code fail the gate.
Underscore-prefixed intentionally unused values and tooling directives remain
supported. Comments explain a durable constraint or reason; change history
belongs in commits and [CHANGELOG.md](CHANGELOG.md).

Lefthook (`lefthook.yml`) runs staged formatting/lint, type checks, a conditional
lockfile check and gitleaks when installed. README, help-article and
comment-hygiene reminders are advisory. Pre-push runs the harness check, the merge
gates, the project checks and the tests related to the change. Never bypass
hooks to make a failing change pass. CI also runs build, security and database
checks; inspect `.github/workflows/` for the actual job conditions.
The two e2e jobs run on `ubuntu-24.04` because Playwright must support the runner image.

## Repository guide

- [src](src/README.md): routes, components, hooks and domain utilities.
- [supabase](supabase/README.md): migrations, seeds and pgTAP checks.
- [test](test/README.md) and [e2e](e2e/README.md): test layers and prerequisites.
- [docs](docs/README.md): operations, design history and audit findings.
- [scripts](scripts/README.md): harness merge gates, opt-in demo recording/composition tools and the staging migration loader. `.gitattributes` keeps `*.sh` on LF line endings.
- [public](public/README.md): static assets (seed images and the service worker).
- [AGENTS.md](AGENTS.md) and [constitution](docs/CONSTITUTION.md): project rules.
- [.claude](.claude/README.md) and [.lefthook](.lefthook/README.md): agent and Git hooks.
- [October audit](docs/meta/2026-10-07-project-audit.md): findings, verification,
  remaining risks and the tracked-file inventory.

Vercel deployments use the Singapore region (`vercel.json`) and deploy `main`
(production) and `staging` (`qkit-staging.merqo.io`) from git; branch previews are
off (see `docs/DEPLOY.md`). Preview uses the staging Supabase project, not
production.

CSV exports quote embedded line breaks and prefix spreadsheet formula-like text
with an apostrophe. Prices and derived monetary totals remain numeric. Importing
an exported formula-like name retains that protective apostrophe as literal text.

Order-board advance requests include the status shown when staff tapped. If
another device already advanced the order, the stale tap asks for a refresh
instead of advancing it a second time. Bulk Mark Ready applies this same guard
and reports partial failures.

Live queue reads page through the database API limit and reject partial results
when a later page fails. ID cursors prevent earlier orders leaving the queue
from shifting later pages. Dashboard booth filters use bounded batches; optional
cup counters run with bounded concurrency and cannot fail the board.

## Security headers and MFA

The admin and dashboard `not-found` pages, the reset-password form and the board empty states render the shared `NotFound`, `ResetPasswordForm` and `EmptyState`; pending Save buttons use `AsyncSubmitButton`.

The public `/faq` page (`src/app/faq/`) is `@merqo/ui`'s `FaqPage` with QKit's own copy, nav and footer.

Dashboard destructive and clipboard actions use the shared `@merqo/ui` components: deleting a booth is a `ConfirmDialog` with a `consequence` and a `confirmPhrase` (the booth name), reversible changes offer `undoToast`, links are copied with `CopyButton`, CSV and PNG saves go through `downloadBlob` or `DownloadButton`, and the Insights History search is a `SearchField` over a day-grouped statement with a CSV download.

The staff portal follows the shared `@merqo/ui` admin standard: `src/lib/admin-manifest.ts` declares its sections and staff actions, every staff write runs through `runAdminAction` (`src/lib/admin-runner.ts`) and is recorded in `qkit.admin_audit`, and `/admin/activity` reads that log. The vendor list and vendor page are the shared `AdminVendorList` and `AdminVendorPage`, fed by `src/lib/admin-vendors.ts`, and staff pages read stall names without creating a profile.

`src/proxy.ts` sets a nonce CSP on every page and `X-Robots-Tag` off production. The admin area requires TOTP MFA; see `src/app/mfa/README.md` and `docs/security/`. The MFA form is a thin adapter over `MfaForm` from `@merqo/ui`.

## Lint

`eslint.config.mjs` consumes the shared `@merqo/ui/eslint` preset (comment and directive hygiene, size and complexity limits, no colour literals or em dashes in `src`) and turns on `merqoNoLocalCopies()` (the `allow` list names the thin wrappers that bind QKit config) and keeps the local temporal-dead-zone `no-use-before-define` rule. `eslint.config.test.ts` asserts the key rules stay at `error`. The baseline blocks in the config list the files that exceed the size or complexity limits; the split-long-files task shrinks them. Colour literals are allowed only in `src/lib/brand.tsx` and `src/app/global-error.tsx`.

Staging printing rehearsal: [candidate QA and release prerequisites](docs/meta/2026-10-27-staging-print-qa.md).

## Multi-drink label candidate

Eligible orders send one label per persisted item unit to PrintKit using its `label_batch` contract. Empty walk-up orders do not print; the default includes non-drink items because stored order items have no drink flag. See [the specification](docs/superpowers/specs/2026-10-29-multi-drink-labels.md) for PrintKit migration/rollout order, partial failure and pending Kopitiam Cart physical verification.

## Plans

merqo owns subscriptions and billing. QKit caches each vendor's tier (free, starter, QKit, plus an Event Pass window) from `POST /api/merqo/entitlement` and gates features from that cache; the app shows no prices. merqo's vendor dashboard reads each vendor's own figures from `GET /api/merqo/vendor-metrics` (see [its README](src/app/api/merqo/vendor-metrics/README.md)).
