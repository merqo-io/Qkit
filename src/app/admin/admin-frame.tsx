"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AdminShell, adminTabs } from "@merqo/ui";
import { admin } from "@/lib/admin-manifest";

export const ADMIN_TABS = adminTabs(admin);

/**
 * Client wrapper that feeds `usePathname()` to the shared AdminShell. The layout
 * stays a Server Component, so its access check and sign-out action reach this
 * frame as plain props.
 */
export function AdminFrame({
  wordmark,
  actions,
  children,
}: {
  wordmark: React.ReactNode;
  actions: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  return (
    <AdminShell
      wordmark={wordmark}
      tabs={ADMIN_TABS}
      pathname={pathname}
      actions={actions}
      LinkComponent={Link}
    >
      {children}
    </AdminShell>
  );
}
