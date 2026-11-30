import Link from "next/link";
import { NotFound } from "@merqo/ui";

/** Branded 404 for the vendor dashboard tree. A stale bookmark or mistyped
 * URL here isn't a customer holding a QR code, so it must not tell a vendor
 * to "scan the booth's QR code" (the root app/not-found.tsx copy). */
export default function DashboardNotFound() {
  return (
    <NotFound
      code="404"
      title="Page not found"
      description="That dashboard page doesn't exist, or the link is out of date."
      homeHref="/dashboard"
      homeLabel="Back to dashboard"
      LinkComponent={Link}
    />
  );
}
