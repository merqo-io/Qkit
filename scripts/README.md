# scripts

## Purpose

Tooling run outside the app: the harness merge gates, the demo-video generator and the staging migration script. (The README-freshness nudge formerly here as `check-readme-freshness.mjs` moved to `.husky/lib/readme-coupling.sh` as part of the lefthook→husky migration.)

## Contents

- `check-route-logging.mjs` fails `pnpm check` when an App Router API handler under `src/app/api` is not wrapped in `withLogging()`.
- `check-*.sh`, `check-comments.{mjs,py}`, `duplicate-tests-ts.mjs`, `scan-secrets.sh`, `test-budget.sh`, `smoke.sh`, `generate-sbom.sh`: one merge gate each, run by `lefthook.yml` and `.claude/ci-gates.sh` (`docs/harness.md`).
- `gate-baseline.sh`, `gate-baselined.sh`: record findings that predate a gate and fail only new ones.
- `gate-ratchet.sh`: refuses a change that weakens a gate compared with the base branch.
- `lib.sh`, `seeded-files.sh`, `seeded-diff.sh`, `run-verify.sh`: shared helpers for the gates and git hooks.
- `set-coverage-floor.sh`, `remove-harness.sh`: run by hand.
- `demo/` — the prospect-facing demo-video generator (Playwright recorder + ffmpeg compositor).
- `staging-migrate.sh`: applies `supabase/migrations` to the staging Supabase project with psql, one transaction per file. Run it inside `postgres:17.6-alpine` with the repo mounted at `/repo` (merqo's `docs/STAGING.md`). With no arguments it bootstraps every file and refuses if the `qkit` schema already exists; with file arguments it applies only those, for the staging-first migration gate. `.gitattributes` keeps it on LF line endings so it runs in a Linux container from a Windows checkout.

## Connectivity

`demo/` has its own suite (`demo/README.md`). The gate scripts are seeded by Protostar and listed in `.claude/harness.json`.

## Parent

[qkit](../README.md)
