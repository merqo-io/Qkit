import { effectiveCardTheme, type CardTheme } from "@/lib/card-theme";
import { resolveEntitlement, storedFromRow } from "@/lib/plan";
// eslint-disable-next-line no-restricted-imports -- type import, no client is created here
import type { createServiceClient } from "@/lib/supabase/server";

/**
 * The skin the customer's ticket wears: the vendor's board theme, if their plan
 * still includes card themes. Only the theme name leaves this function. A look
 * is not worth failing a customer's order page over, so any read error answers
 * Clean.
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
