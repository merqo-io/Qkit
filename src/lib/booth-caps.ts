import { resolveEntitlement, storedFromRow } from "@/lib/plan";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * Whether a booth's stored stock and daily caps apply: only while its vendor is
 * on Pro or has a running Event Pass, matching the public booth RPC, which
 * drops them for everyone else. Any read failure answers false so a customer
 * never reads as sold out on a guess; the database triggers stay the real limit.
 */
export async function boothCapsApply(boothId: string): Promise<boolean> {
  try {
    const supabase = await createServiceClient();
    const { data: booth, error: boothError } = await supabase
      .from("booths")
      .select("vendor_id")
      .eq("id", boothId)
      .maybeSingle();
    if (boothError || !booth) return false;
    const { data, error } = await supabase
      .from("vendor_entitlements")
      .select(
        "tier, founder, stats_window, event_pass_starts_at, event_pass_ends_at, valid_until",
      )
      .eq("vendor_id", booth.vendor_id)
      .maybeSingle();
    if (error) return false;
    return resolveEntitlement(data ? storedFromRow(data) : null, Date.now())
      .stockCaps;
  } catch {
    return false;
  }
}
