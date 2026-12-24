"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AuthShell,
  ElevatedCard,
  FestiveLoginDecoration,
  FestiveMotif,
  LoginForm,
  PasswordRequirementsHint,
  navigatingAway,
  type LoginCredentials,
  type LoginMode,
} from "@merqo/ui";
import { Skeleton } from "@merqo/ui/primitives";

import { Wordmark } from "@/components/landing/wordmark";
import { loginSchema } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/client";
import { PASSWORD_REQUIREMENTS_HINT } from "@/lib/weak-password";
import {
  CONNECT_ERROR,
  mapAuthError,
  mapAuthErrorObject,
  validationError,
} from "./auth-errors";

const LINK_ERROR = "That link is invalid or has expired. Request a new one.";

function setModeInUrl(mode: LoginMode) {
  const url = new URL(window.location.href);
  if (mode === "signup") url.searchParams.set("mode", "signup");
  else url.searchParams.delete("mode");
  window.history.replaceState(null, "", url);
}

function validate(credentials: LoginCredentials) {
  const parsed = loginSchema.safeParse(credentials);
  if (parsed.success) return null;
  return validationError(parsed.error.issues[0]?.message ?? CONNECT_ERROR);
}

function LoginScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<LoginMode>(
    searchParams.get("mode") === "signup" ? "signup" : "signin",
  );
  const [confirming, setConfirming] = useState(false);
  const isSignin = mode === "signin";

  function changeMode(next: LoginMode) {
    setMode(next);
    setConfirming(false);
    setModeInUrl(next);
  }

  async function enterDashboard() {
    router.push("/dashboard");
    router.refresh();
    await navigatingAway();
  }

  async function onPasswordSignIn(credentials: LoginCredentials) {
    const invalid = validate(credentials);
    if (invalid) return invalid;
    const { error } = await createClient().auth.signInWithPassword(credentials);
    if (error) return { error };
    await enterDashboard();
  }

  async function onPasswordSignUp(credentials: LoginCredentials) {
    const invalid = validate(credentials);
    if (invalid) return invalid;
    const { data, error } = await createClient().auth.signUp(credentials);
    if (error) return { error };
    if (!data.session) {
      setConfirming(true);
      return { confirmEmail: credentials.email };
    }
    await enterDashboard();
  }

  async function onGoogleSignIn() {
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        queryParams: { hl: "en" },
      },
    });
    if (error) return { error };
    await navigatingAway();
  }

  async function onForgotPassword(email: string) {
    const parsed = loginSchema.shape.email.safeParse(email);
    if (!parsed.success) return validationError("Enter a valid email first.");
    const { error } = await createClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
    });
    if (error) return { error };
    return { notice: `We sent a password reset link to ${email}.` };
  }

  const heading = isSignin
    ? {
        title: "Welcome back",
        subtitle: "Sign in to your vendor dashboard.",
      }
    : {
        title: "Create your account",
        subtitle: "Set up a vendor account in seconds.",
      };

  return (
    <AuthShell
      wordmark={
        <span className="relative inline-block">
          <Link
            href="/"
            aria-label="QKit home"
            className="inline-block transition-opacity hover:opacity-80"
          >
            <Wordmark size="xl" />
          </Link>
          <FestiveMotif />
        </span>
      }
      // No `now`: the device clock alone decides here, so there is nothing to
      // hydrate differently.
      signature={<FestiveMotif placement="corner" />}
      decoration={<FestiveLoginDecoration />}
      tagline="Run your booth. Watch orders land live."
      title={confirming ? "Almost there" : heading.title}
      subtitle={confirming ? undefined : heading.subtitle}
    >
      <LoginForm
        defaultMode={mode}
        onModeChange={changeMode}
        onPasswordSignIn={onPasswordSignIn}
        onPasswordSignUp={onPasswordSignUp}
        onGoogleSignIn={onGoogleSignIn}
        onForgotPassword={onForgotPassword}
        mapError={mapAuthError}
        mapErrorObject={mapAuthErrorObject}
        connectErrorMessage={CONNECT_ERROR}
        emailRequiredMessage="Enter your email first."
        emailPlaceholder="you@business.sg"
        passwordLabelSlot={(mode) =>
          mode === "signup" ? (
            <PasswordRequirementsHint content={PASSWORD_REQUIREMENTS_HINT} />
          ) : null
        }
        modeTogglePrompt={{
          signin: "New to QKit?",
          signup: "Already have an account?",
        }}
        confirmEmailTitle="Check your email"
        initialError={
          searchParams.get("error") === "link" ? LINK_ERROR : undefined
        }
      />
    </AuthShell>
  );
}

function LoginSkeleton() {
  return (
    <main
      role="status"
      aria-busy="true"
      className="flex min-h-screen items-center justify-center p-5"
    >
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center gap-2">
          <Skeleton className="h-9 w-28 rounded-lg" />
          <Skeleton className="h-4 w-56 rounded" />
        </div>
        <ElevatedCard className="px-7 pt-9 pb-8">
          <Skeleton className="h-8 w-2/3 rounded-lg" />
          <Skeleton className="mt-3 h-4 w-3/4 rounded" />
          <div className="mt-7 space-y-5">
            <Skeleton className="h-12 w-full rounded-lg" />
            <Skeleton className="h-11 w-full rounded-lg" />
            <Skeleton className="h-11 w-full rounded-lg" />
            <Skeleton className="h-12 w-full rounded-lg" />
          </div>
        </ElevatedCard>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoginSkeleton />}>
      <LoginScreen />
    </Suspense>
  );
}
