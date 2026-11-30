"use server";

import { revalidatePath } from "next/cache";
import { loadEntitlement } from "@/lib/supabase/get-entitlement";
import { createServerClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/schemas";
import { setupKind, vendorPaymentSetup } from "@/lib/paykit/payment-setup";
import { paymentMarker } from "@/lib/payment-marker";
import { fail, ok, type ActionResult } from "@/lib/action-result";

/**
 * One-tap "Turn on payments" from the Go live card, for a vendor who saved
 * their details in paykit but never flipped this booth's switch. Refuses when
 * paykit has nothing usable so no order can owe a payment nobody can make.
 */
export async function turnOnBoothPayment(
  boothId: string,
): Promise<ActionResult> {
  if (!uuidSchema.safeParse(boothId).success) return fail("Invalid booth");

  const { user } = await loadEntitlement();
  if (!user) return fail("Not authenticated");

  const setup = await vendorPaymentSetup(user.id);
  const marker =
    setup.state === "unreachable" ? null : paymentMarker(setupKind(setup));
  if (!marker) return fail("Set up payment in paykit first");

  const supabase = await createServerClient();
  const { data: updated, error } = await supabase
    .from("booths")
    .update({ payment: marker })
    .eq("id", boothId)
    .select("id")
    .maybeSingle();
  if (error || !updated) return fail("Could not update booth");

  revalidatePath("/dashboard", "layout");
  return ok();
}
