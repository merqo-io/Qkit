import type { createServiceClient } from "@/lib/supabase/server";
import { resolveEntitlement, storedFromRow } from "@/lib/plan";

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

/**
 * Whether a vendor's plan includes counter ops: the customer TV display
 * and printkit labels. Server-side counterpart to
 * `Entitlement.counterOps` for paths that run without the vendor's session
 * (customer pages, fire-and-forget notifiers). A failed read answers false:
 * these paths are all best-effort extras, so skipping beats sending to a
 * vendor who may not be entitled.
 */
export async function vendorHasCounterOps(
  supabase: ServiceClient,
  vendorId: string,
  nowMs: number = Date.now(),
): Promise<boolean> {
  const { data, error } = await supabase
    .from("vendor_entitlements")
    .select(
      "tier, founder, stats_window, event_pass_starts_at, event_pass_ends_at, valid_until",
    )
    .eq("vendor_id", vendorId)
    .maybeSingle();
  if (error) {
    console.error("vendorHasCounterOps: read failed", error.message);
    return false;
  }
  return resolveEntitlement(data ? storedFromRow(data) : null, nowMs)
    .counterOps;
}
