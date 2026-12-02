import Link from "next/link";
import { AuthShell } from "@merqo/ui";

import { Wordmark } from "@/components/landing/wordmark";
import { ResetPasswordForm } from "./reset-password-form";

export const revalidate = 0;

export default function ResetPasswordPage() {
  return (
    <AuthShell
      wordmark={
        <Link
          href="/"
          aria-label="QKit home"
          className="inline-block transition-opacity hover:opacity-80"
        >
          <Wordmark size="lg" />
        </Link>
      }
      title="Set a new password"
      subtitle="Choose a new password for your account."
    >
      <ResetPasswordForm />
    </AuthShell>
  );
}
