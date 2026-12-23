import type { createServiceClient } from "@/lib/supabase/server";
import { findAuthUserByEmail, listAllAuthUsers } from "@/lib/merqo/auth";

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

export type VendorLookup =
  | { kind: "found"; vendor: { id: string; created_at: string } }
  | { kind: "not_found" }
  | { kind: "unavailable" };

/**
 * Email to `vendors` row for the merqo-facing per-vendor routes. A failed read
 * is kept apart from a missing vendor so an outage never reports as a 404.
 */
export async function findVendorByEmail(
  supabase: ServiceClient,
  email: string,
  logPrefix: string,
): Promise<VendorLookup> {
  const usersRes = await listAllAuthUsers(supabase, logPrefix);
  if (usersRes.error) {
    console.error(`${logPrefix}: read failed`, usersRes.error.message);
    return { kind: "unavailable" };
  }

  const user = findAuthUserByEmail(
    (usersRes.data?.users ?? []).map((u) => ({
      id: u.id,
      email: u.email ?? null,
    })),
    email,
  );
  if (!user) return { kind: "not_found" };

  const vendorRes = await supabase
    .from("vendors")
    .select("id, created_at")
    .eq("id", user.id)
    .maybeSingle();
  if (vendorRes.error) {
    console.error(`${logPrefix}: read failed`, vendorRes.error.message);
    return { kind: "unavailable" };
  }
  return vendorRes.data
    ? { kind: "found", vendor: vendorRes.data }
    : { kind: "not_found" };
}
