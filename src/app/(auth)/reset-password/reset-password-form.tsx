"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  PasswordRequirementsHint,
  ResetPasswordForm as SharedResetPasswordForm,
} from "@merqo/ui";

import { createClient } from "@/lib/supabase/client";
import { Ticket } from "@/components/widgets/ticket";
import { navigatingAway } from "@/hooks/use-async-action";
import {
  PASSWORD_REQUIREMENTS_HINT,
  passwordErrorToast,
} from "@/lib/weak-password";

type SessionState = "checking" | "ready" | "expired" | "failed";

/**
 * Sets a new password on the recovery session established by /auth/callback
 * (the reset link exchanges its code there, then forwards here). If no session
 * is present the link was already used or expired, so the shared form shows its
 * expired panel with a way back to sign in rather than a form that would fail.
 */
export function ResetPasswordForm() {
  const router = useRouter();
  const supabase = createClient();
  const [state, setState] = useState<SessionState>("checking");

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(
      ({ data }) => {
        if (active) setState(data.user ? "ready" : "expired");
      },
      () => {
        if (active) setState("failed");
      },
    );
    return () => {
      active = false;
    };
  }, [supabase]);

  async function onSubmit(password: string) {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      toast.error(passwordErrorToast(error));
      return;
    }
    toast.success("Password updated");
    router.push("/dashboard");
    router.refresh();
    await navigatingAway();
  }

  return (
    <Ticket shadow="lifted" className="px-7 py-8">
      <SharedResetPasswordForm
        state={state}
        onSubmit={onSubmit}
        title="Set a new password"
        signInHref="/login"
        LinkComponent={Link}
        passwordLabelSlot={
          <PasswordRequirementsHint content={PASSWORD_REQUIREMENTS_HINT} />
        }
        confirmLabel="Confirm new password"
        tooShortMessage="Password must be at least 8 characters"
        mismatchMessage="Passwords do not match"
        expiredBody="Password reset links can only be used once, and they expire after a short while. Request a fresh one from the sign-in page."
        failedBody="Check your connection and reload this page, or return to sign in."
      />
    </Ticket>
  );
}
