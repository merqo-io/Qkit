"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase/server";
import { loadEntitlement } from "@/lib/supabase/get-entitlement";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import {
  createDiscountCodeSchema,
  expiryInstant,
  type CreateDiscountCodeInput,
} from "@/lib/discount";
import { uuidSchema } from "@/lib/schemas";

const PATH = "/dashboard/discounts";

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
  const { error } = await supabase.from("discount_codes").insert({
    code: parsed.data.code,
    kind: parsed.data.kind,
    value: Math.round(parsed.data.value * 100) / 100,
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
