import type { Metadata } from "next";
import Link from "next/link";
import { AuthConfirmForm, AuthConfirmInvalid, AuthShell } from "@merqo/ui";
import { readAuthConfirmParams } from "@merqo/ui/auth";

import { Wordmark } from "@/components/landing/wordmark";

export const metadata: Metadata = {
  title: "Continue | QKit",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export const revalidate = 0;

export default async function AuthConfirmPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = readAuthConfirmParams(await searchParams);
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
      title="One more step"
    >
      {params ? (
        <AuthConfirmForm
          tokenHash={params.tokenHash}
          type={params.type}
          next={params.next}
        />
      ) : (
        <AuthConfirmInvalid />
      )}
    </AuthShell>
  );
}
