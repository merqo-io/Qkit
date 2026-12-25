# reset-password

## Purpose

Password-reset page reached from a Supabase recovery-email link — lets a vendor set a new password once Supabase has established a recovery session.

## Contents

- `page.tsx` — `ResetPasswordPage` server component (`revalidate = 0`). Renders `AuthShell` (QKit wordmark, title "Set a new password") around `ResetPasswordForm`; no data fetching of its own.
- `reset-password-form.tsx` — `ResetPasswordForm` client component. On mount calls `supabase.auth.getUser()` to check whether a recovery session exists (`"checking" | "ready" | "expired" | "failed"` state). If no session, shows an expired-link message with a link back to `/login`. If ready, renders the shared form (validated on submit for length and a matching confirmation); on submit calls `supabase.auth.updateUser({ password })`, toasts success (a failure toasts safe copy, never the Supabase message), then `router.push("/dashboard")` + `router.refresh()`, awaiting `navigatingAway()` from `@/hooks/use-async-action` to avoid a state update after navigation.

## Connectivity

Reached after `/auth/callback` exchanges the Supabase recovery-link code for a session and forwards here (see `src/app/auth/`). `reset-password-form.tsx` talks directly to Supabase Auth via `createClient()` (`@/lib/supabase/client`) rather than a server action — password update is a client-side Supabase Auth call. On success it redirects into `/dashboard`.

`reset-password-form.tsx` shows `PASSWORD_REQUIREMENTS_HINT` (`@/lib/weak-password`) through the shared `PasswordRequirementsHint`, and turns a `weak_password` error into rule-specific copy via `passwordErrorToast`, which also words `same_password`, and takes a generic fallback for every other error.

`reset-password-form.tsx` renders the shared `ResetPasswordForm` from `@merqo/ui` (the card comes from `AuthShell` in the page); the shared form owns the fields, validation and pending state, and QKit supplies the session check, the Supabase `updateUser` call, the toasts and the redirect.

## Parent

[(auth)](../README.md)
