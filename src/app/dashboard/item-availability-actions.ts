"use server";
import { z } from "zod";
import { createServerClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/supabase/get-user";
import { uuidSchema } from "@/lib/schemas";
import { fail, ok, type ActionResult } from "@/lib/action-result";

const inputSchema = z.object({
  boothId: uuidSchema,
  itemId: z.string().min(1).max(100),
  available: z.boolean(),
});

/**
 * Flips one menu item's `available` flag (false = sold out) from the live
 * board. Patches only that field on the stored item, so options, costs and
 * images are untouched, and uses the same menu_revision guard as the menu
 * editor so it can't overwrite a concurrent edit. RLS (booths_vendor_all)
 * scopes the read and write to the caller's own booths.
 */
export async function setItemAvailability(
  boothId: string,
  itemId: string,
  available: boolean,
): Promise<ActionResult> {
  const parsed = inputSchema.safeParse({ boothId, itemId, available });
  if (!parsed.success) return fail("Invalid item");

  if (!(await getUser())) return fail("Not authenticated");

  const supabase = await createServerClient();

  const { data: booth } = await supabase
    .from("booths")
    .select("menu_items, menu_revision")
    .eq("id", parsed.data.boothId)
    .maybeSingle();
  if (!booth || !Array.isArray(booth.menu_items)) {
    return fail("Booth not found");
  }

  let found = false;
  const menu_items = booth.menu_items.map((raw) => {
    if (
      typeof raw === "object" &&
      raw !== null &&
      (raw as { id?: unknown }).id === parsed.data.itemId
    ) {
      found = true;
      return { ...raw, available: parsed.data.available };
    }
    return raw;
  });
  if (!found) return fail("Item not found");

  const { data: updated, error } = await supabase
    .from("booths")
    .update({ menu_items, menu_revision: booth.menu_revision + 1 })
    .eq("id", parsed.data.boothId)
    .eq("menu_revision", booth.menu_revision)
    .select("id")
    .maybeSingle();
  if (error) return fail("Could not update the item");
  if (!updated) return fail("The menu changed. Try again.");
  return ok();
}
