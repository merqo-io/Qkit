"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase/server";
import {
  boardSettingsPatchSchema,
  type BoardSettingsPatch,
} from "@/lib/schemas";
import { cardThemeSchema, type CardTheme } from "@/lib/card-theme";
import { resolveEntitlement, storedFromRow } from "@/lib/plan";
import { fail, ok, type ActionResult } from "@/lib/action-result";

/**
 * Update the vendor's live-order-board preferences (vendors.board_settings).
 * The invoker RPC locks and merges the caller's vendor row under existing RLS.
 */
export async function updateBoardSettings(
  input: BoardSettingsPatch,
): Promise<ActionResult> {
  const parsed = boardSettingsPatchSchema.safeParse(input);
  if (!parsed.success)
    return fail(parsed.error.issues[0]?.message ?? "Invalid settings");

  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("Not signed in");

  const { error } = await supabase.rpc("patch_board_settings", {
    p_patch: parsed.data,
  });

  if (error) {
    console.error("updateBoardSettings failed", error.message);
    return fail("Could not save settings");
  }

  revalidatePath("/dashboard", "layout");
  return ok();
}

/**
 * Pick the order-card skin on the vendor board (vendors.card_theme). Clean is
 * free; Ticket and Receipt need a plan with card themes, checked here and not
 * only in the picker so a hand-built call cannot unlock them. The write goes
 * through the vendor's own session, so RLS keeps it to their own row.
 */
export async function updateCardTheme(input: CardTheme): Promise<ActionResult> {
  const parsed = cardThemeSchema.safeParse(input);
  if (!parsed.success) return fail("Pick Clean, Ticket or Receipt");

  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("Not signed in");

  if (parsed.data !== "clean") {
    const { data: row, error: planError } = await supabase
      .from("vendor_entitlements")
      .select(
        "tier, founder, stats_window, event_pass_starts_at, event_pass_ends_at, valid_until",
      )
      .eq("vendor_id", user.id)
      .maybeSingle();
    if (planError) {
      console.error("updateCardTheme plan read failed", planError.message);
      return fail("Could not check your plan");
    }
    const entitlement = resolveEntitlement(
      row ? storedFromRow(row) : null,
      Date.now(),
    );
    if (!entitlement.cardThemes)
      return fail("Ticket and Receipt cards come with the Qkit plan");
  }

  const { error } = await supabase
    .from("vendors")
    .update({ card_theme: parsed.data })
    .eq("id", user.id);
  if (error) {
    console.error("updateCardTheme failed", error.message);
    return fail("Could not save the card style");
  }

  revalidatePath("/dashboard", "layout");
  return ok();
}
