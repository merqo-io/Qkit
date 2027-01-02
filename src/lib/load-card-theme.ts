import { effectiveCardTheme, type CardTheme } from "@/lib/card-theme";
import { resolveEntitlement, storedFromRow } from "@/lib/plan";
import type { createServiceClient } from "@/lib/supabase/server";

/**
 * The vendor's board theme, if their plan still includes themes. Any read error
 * answers Clean, so a look never fails a customer's order page.
 */
export async function loadCardTheme(
  supabase: Awaited<ReturnType<typeof createServiceClient>>,
  vendorId: string,
): Promise<CardTheme> {
  try {
    const [vendor, entitlement] = await Promise.all([
      supabase
        .from("vendors")
        .select("card_theme")
        .eq("id", vendorId)
        .maybeSingle(),
      supabase
        .from("vendor_entitlements")
        .select(
          "tier, founder, stats_window, event_pass_starts_at, event_pass_ends_at, valid_until",
        )
        .eq("vendor_id", vendorId)
        .maybeSingle(),
    ]);
    if (vendor.error || entitlement.error) return "clean";
    const { cardThemes } = resolveEntitlement(
      entitlement.data ? storedFromRow(entitlement.data) : null,
      Date.now(),
    );
    return effectiveCardTheme(vendor.data?.card_theme, cardThemes);
  } catch {
    return "clean";
  }
}
