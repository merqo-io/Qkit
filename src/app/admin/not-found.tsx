import Link from "next/link";
import { NotFound } from "@merqo/ui";

/** Branded 404 for the Merqo-team admin console. It can't reuse the root's
 * customer/QR-code copy, so it passes its own description and home link. */
export default function AdminNotFound() {
  return (
    <NotFound
      code="404"
      title="Page not found"
      description="That admin page doesn't exist, or the link is out of date."
      homeHref="/admin"
      homeLabel="Back to admin"
      LinkComponent={Link}
    />
  );
}
