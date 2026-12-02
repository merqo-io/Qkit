# reset-password

## Purpose

Password-reset page reached from a Supabase recovery-email link — lets a vendor set a new password once Supabase has established a recovery session.

## Contents

- `page.tsx` — `ResetPasswordPage` server component (`revalidate = 0`). Renders the QKit brand lockup and hands off to `ResetPasswordForm`; no data fetching of its own.
- `reset-password-form.tsx` — `ResetPasswordForm` client component. On mount calls `supabase.auth.getUser()` to check whether a recovery session exists (`"checking" | "ready" | "expired" | "failed"` state). If no session, shows an expired-link message with a link back to `/login`. If ready, renders the shared form (titled "Set a new password", validated on submit for length and a matching confirmation); on submit calls `supabase.auth.updateUser({ password })`, toasts success/failure, then `router.push("/dashboard")` + `router.refresh()`, awaiting `navigatingAway()` from `@/hooks/use-async-action` to avoid a state update after navigation.

## Connectivity

Reached after `/auth/callback` exchanges the Supabase recovery-link code for a session and forwards here (see `src/app/auth/`). `reset-password-form.tsx` talks directly to Supabase Auth via `createClient()` (`@/lib/supabase/client`) rather than a server action — password update is a client-side Supabase Auth call. On success it redirects into `/dashboard`.

`reset-password-form.tsx` shows `PASSWORD_REQUIREMENTS_HINT` (`@/lib/weak-password`) in a tap `InfoTooltip` ("Password requirements"), and turns a `weak_password` error into rule-specific copy via `passwordErrorToast`.

`reset-password-form.tsx` wraps the shared `ResetPasswordForm` from `@merqo/ui` in a `Ticket`; the shared form owns the fields, validation and pending state, and QKit supplies the session check, the Supabase `updateUser` call, the toasts and the redirect.

## Parent

[(auth)](../README.md)
