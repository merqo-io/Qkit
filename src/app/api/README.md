# api

## Purpose

Route-handler API endpoints (as opposed to server actions, which live under `app/actions/` and each feature's own folder) — the surface other systems and external callers hit over HTTP.

## Contents

- `merqo/`, bearer-token-authenticated endpoints the sibling merqo product calls into: usage metrics, vendor status lookup, per-vendor activity detail, vendor push-provisioning and the entitlement push.
- `printkit/` — bearer-token-authenticated endpoint the sibling PrintKit product calls into: print-job status callbacks. See its own README.
- `paykit/` — bearer-token-authenticated endpoint the sibling PayKit product calls into: payment-status callbacks. See its own README.
- `health/`: unauthenticated uptime probe that returns no data about the app. See its own README.
- `cron/` — the scheduled payment check, called by the database and guarded by its own bearer secret. See `cron/payment-check/README.md`.
- `v1/` — QKit's own versioned public API (currently a `sales` export endpoint under `v1/sales/summary`; see its own README).

## Connectivity

`merqo/` is a machine-to-machine integration surface, secured by a shared-secret `Authorization: Bearer` header checked with a constant-time comparison (`timingSafeEqual`) via shared helpers in `@/lib/merqo/auth`, there is no session/cookie auth here, unlike the rest of the app. Three routes (`metrics`, `vendor-activity`, `vendor-status`) check against `MERQO_METRICS_SECRET`; `vendor-provision` and `entitlement` are write capabilities and are deliberately gated by a separate `MERQO_PROVISION_SECRET` instead. `printkit/` is the same machine-to-machine shape but its own dedicated `PRINTKIT_CALLBACK_SECRET` via `@/lib/qkit-printkit-auth`, a plain shared secret with no `kit_slug:` prefix, since PrintKit has exactly one caller for it (unlike QKit's own outbound `PAYKIT_KIT_SECRET` calls, which do prefix). `paykit/` is the same shape again, behind its own `PAYKIT_CALLBACK_SECRET` via `@/lib/qkit-paykit-auth`. `v1/` is QKit's own external API, versioned separately from `merqo/`. QKit's own Telegram bot webhook (formerly `telegram/webhook`) was retired 2026-08-16 in favor of merqo's shared bot, this repo no longer receives Telegram traffic directly; see `docs/superpowers/specs/2026-08-16-vendor-telegram-connect-design.md`.

## Parent

[app](../README.md)
