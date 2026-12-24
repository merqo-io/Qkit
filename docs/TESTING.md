# Testing

Moved from `AGENTS.md` (context diet). The run commands stay in its Commands block.

E2E (Playwright, `e2e/`) is a small critical-path smoke against a REAL local
Supabase — it covers the `proxy.ts` auth guard and customer checkout through
payment claim and initial numbered tracking, and vendor fulfillment on the
board (`vendor-fulfillment.spec.ts`: Mark paid & start, Mark Ready, Mark
Picked Up, with the customer page and the TV screen following). Batch select,
"Mark all ready" and bump are not covered. To run:

1. Docker running, then `supabase start`
2. apply migrations + the `supabase/seed/coffee-cart.sql` seed (CI first
   applies `ci-auth-bootstrap.sql`), and `supabase/seed/e2e-merqo-stub.sql`
   for the vendor spec (qkit's own migrations have no `merqo` schema); the
   seed vendor needs the `qkit` tier (a `vendor_entitlements` row, as
   `ci-auth-bootstrap.sql` and `demo-two-booths.sql` insert) for the TV display
3. export the local `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` (from
   `supabase status -o env`, see `e2e/README.md`), then `pnpm test:e2e`
   (auto-starts `pnpm dev`; `E2E_PORT` if 3000 is taken)
   `auth-guard.spec.ts` needs only a booting app; the order specs need the
   coffee-cart seed (the "Kopitiam Cart" booth).
   `order-concurrency.spec.ts` needs only migrations plus the Supabase URL and
   secret key (no seed, no browser): it fires concurrent `place_order` RPCs at
   fresh booths to prove unique numbers, idempotency and the daily cap hold.
   It skips if the variables are unset or Supabase is unreachable. Run alone:
   `pnpm test:e2e -- e2e/order-concurrency.spec.ts`.

Mutation testing (Stryker) is scoped to `src/lib` — the pure business logic.
Components/actions/supabase clients are excluded (I/O- or DOM-bound, low signal).
**Advisory only** — non-blocking (no CI gate); run on demand when changing
`src/lib` and treat survivors as a review prompt (many remaining are equivalent
mutants). Component behavior is covered by RTL+jsdom tests (`*.dom.test.tsx`),
unit logic by node tests (`*.test.ts`).

## DB types drift check

`src/lib/db-types/generated.ts` is the raw output of
`supabase gen types typescript --local --schema qkit` against the schema that
`supabase/migrations` builds. It is never hand-edited and is excluded from
prettier and eslint so CI output and the committed file match byte for byte.
`src/lib/db-types/schema-compat.ts` compares it with the hand-written
`Database["qkit"]` types at typecheck time (`pnpm check`): table and column
sets, optionality, nullability, non-JSONB types, enums and RPC Args/Returns
must agree. JSONB columns may be narrower by hand. A mismatch names the table,
column or function in the tsc error.
Views and composite types must stay empty on both sides. Deliberate deviations
(optional Row columns kept for fixtures, a nullable set-returning column the
generator cannot see) live in the `Allowed` list in `schema-compat.ts`, each
with the reason.

After a migration that changes tables, columns, enums or functions:

1. Push. The `db` CI job regenerates the types and fails its "Check generated
   DB types" step when `generated.ts` is stale.
2. Download the `db-types-generated` artifact from that run and commit it as
   `src/lib/db-types/generated.ts`. Or run `pnpm db:types:gen` after
   `supabase start` in Linux/WSL; the Supabase CLI does not run on the Windows
   dev box.
3. Run `pnpm check`; fix the hand-written types in `src/lib/db-types/` and
   `src/lib/types.ts` until `schema-compat.ts` is clean.

## Test booths

Staging and production share one matrix of `TEST · <case>` booths, created by
`supabase/seed/test-booths.sql` (run by hand in the Supabase SQL Editor). Booth
names, UUIDs, settings, what each tests and the per-environment paykit/printkit
steps are in the
[Test booth matrix](../supabase/seed/README.md#test-booth-matrix). Never QR-order
on a printing booth in production unless a real print is intended.
