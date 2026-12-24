# login

## Purpose

Vendor sign-in page — combines email/password sign-in, sign-up, Google OAuth, and password-reset-request into a single client component so a vendor never has to navigate away to switch modes.

## Contents

- `layout.tsx` — exports `metadata` (title "Sign in"); passes children through.
- `page.tsx` - default-exports `LoginPage`, which wraps `LoginScreen` in a `Suspense` boundary (needed for `useSearchParams`) with a form-shaped `Skeleton` fallback. `LoginScreen` (`"use client"`) renders `@merqo/ui`'s `LoginForm` inside `AuthShell`:
  - `?mode=signup` picks the initial mode; toggling rewrites the URL with `history.replaceState` and the shell title follows the mode. `?error=link` is passed as `initialError`.
  - Callbacks validate with `loginSchema` (`@/lib/schemas`, 8-character password minimum) and call `supabase.auth.signInWithPassword`, `signUp`, `signInWithOAuth` (Google, `/auth/callback`) and `resetPasswordForEmail` (`/auth/callback?next=/reset-password`). Supabase errors are returned as `{ error }` objects, never as messages.
  - Sign-up without a session returns `{ confirmEmail }`, so the form shows its "Check your email" panel; the reset request returns an inline `{ notice }`.
  - Sign-up mode shows the shared `PasswordRequirementsHint` beside the password label via `passwordLabelSlot`.
  - During a festival run the shell takes `FestiveLoginDecoration` as `decoration`, a corner `FestiveMotif` as `signature` and a second motif beside the wordmark, outside the home link. None is given `now`, so the server HTML is plain and the browser clock decides after hydration.
- `auth-errors.ts` - `mapAuthErrorObject` and `mapAuthError` turn Supabase error codes, status and weak-password reasons into safe copy (wrong credentials, unconfirmed email, rate limit, rule-specific weak password) and fall back to the per-context generic line. The raw `error.message` never reaches the UI.

## Connectivity

Imports `loginSchema`/`LoginInput` from `src/lib/schemas.ts`, the browser Supabase client from `src/lib/supabase/client.ts`, and `navigatingAway` from `@merqo/ui`. Successful sign-in/sign-up navigates to `/dashboard` (guarded by `src/proxy.ts`); the reset-request path hands off to `src/app/auth/callback` → `src/app/(auth)/reset-password/`. Google OAuth also flows through `/auth/callback`.

## Shared package note

`google-mark.tsx` moved to `@merqo/ui` (v0.31.0) as `GoogleMark` — it was byte-identical in all five repos.

## Parent

[(auth)](../README.md)

The `Wordmark` passes `size="xl"` so the shared wordmark shell keeps the previous text size.

`auth-errors.ts` now classifies errors with `authErrorMessage` from `@merqo/ui`; the only qkit copy kept is the shorter "Wrong email or password." for `invalid_credentials`, and `userMessage` validation text passes through untouched.
