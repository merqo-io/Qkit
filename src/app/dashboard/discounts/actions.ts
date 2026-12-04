"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase/server";
import { loadEntitlement } from "@/lib/supabase/get-entitlement";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import {
  createDiscountCodeSchema,
  expiryInstant,
  freeItemIssue,
  type CreateDiscountCodeInput,
} from "@/lib/discount";
import { parseMenuItems, uuidSchema } from "@/lib/schemas";

const PATH = "/dashboard/discounts";

function storedValue(kind: string, value: number | undefined): number | null {
  if (kind === "free_item" || value === undefined) return null;
  return Math.round(value * 100) / 100;
}

async function freeItemProblem(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  kind: string,
  boothId: string | undefined,
  itemId: string | undefined,
): Promise<string | null> {
  if (kind !== "free_item" || !boothId || !itemId) return null;
  const { data: booth } = await supabase
    .from("booths")
    .select("menu_items")
    .eq("id", boothId)
    .maybeSingle();
  if (!booth) return "Pick a booth";
  return freeItemIssue(parseMenuItems(booth.menu_items), itemId);
}

export async function createDiscountCode(
  input: CreateDiscountCodeInput,
): Promise<ActionResult> {
  const parsed = createDiscountCodeSchema.safeParse(input);
  if (!parsed.success)
    return fail(parsed.error.issues[0]?.message ?? "Invalid code");

  const { user, entitlement } = await loadEntitlement();
  if (!user) return fail("Not signed in");
  if (!entitlement.discountCodes)
    return fail("Discount codes need Pro or an Event Pass.");

  const supabase = await createServerClient();
  const { kind, boothId, itemId, value } = parsed.data;

  const issue = await freeItemProblem(supabase, kind, boothId, itemId);
  if (issue) return fail(issue);

  const { error } = await supabase.from("discount_codes").insert({
    code: parsed.data.code,
    kind,
    value: storedValue(kind, value),
    booth_id: boothId ?? null,
    item_id: kind === "free_item" ? (itemId ?? null) : null,
    expires_at: expiryInstant(parsed.data.expiresOn),
    max_uses: parsed.data.maxUses ?? null,
  });
  if (error) {
    if (error.code === "23505") return fail("You already have that code.");
    console.error("createDiscountCode failed", error.message);
    return fail("Could not create the code.");
  }
  revalidatePath(PATH);
  return ok();
}

export async function setDiscountCodeActive(
  id: string,
  active: boolean,
): Promise<ActionResult> {
  if (!uuidSchema.safeParse(id).success) return fail("Invalid code");
  const supabase = await createServerClient();
  const { error } = await supabase
    .from("discount_codes")
    .update({ active })
    .eq("id", id);
  if (error) {
    console.error("setDiscountCodeActive failed", error.message);
    return fail("Could not update the code.");
  }
  revalidatePath(PATH);
  return ok();
}

export async function deleteDiscountCode(id: string): Promise<ActionResult> {
  if (!uuidSchema.safeParse(id).success) return fail("Invalid code");
  const supabase = await createServerClient();
  const { error } = await supabase.from("discount_codes").delete().eq("id", id);
  if (error) {
    console.error("deleteDiscountCode failed", error.message);
    return fail("Could not delete the code.");
  }
  revalidatePath(PATH);
  return ok();
}
