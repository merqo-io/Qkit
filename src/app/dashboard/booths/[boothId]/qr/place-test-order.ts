"use server";

import { z } from "zod";
import { createServerClient } from "@/lib/supabase/server";
import { parseMenuItems, uuidSchema } from "@/lib/schemas";
import { expectsPayment, paymentKindOf } from "@/lib/payment-marker";
import type { MenuItem, SelectedOption } from "@/lib/types";
import { fail, ok, type ActionResult } from "@/lib/action-result";

const TEST_CUSTOMER_NAME = "TEST ORDER";

/**
 * One-tap free test order from the Go live card. Goes through the same
 * `place_walkup_order` RPC the board's walk-up dialog uses, which checks the
 * caller owns the booth. Refuses for a booth that takes payment so a test can
 * never owe or settle money; the order is named TEST ORDER so the board shows
 * it as a test. A required single-choice group gets its first choice, sent as
 * `options` by label like the customer flow. `p_is_test` makes the order invisible to stats, billing,
 * stock, limits and printing.
 */
export async function placeTestOrder(
  boothId: string,
): Promise<ActionResult<{ orderNumber: string }>> {
  if (!uuidSchema.safeParse(boothId).success) return fail("Invalid booth");

  const supabase = await createServerClient();
  const { data: booth } = await supabase
    .from("booths")
    .select("menu_items, payment, is_active")
    .eq("id", boothId)
    .maybeSingle();
  if (!booth) return fail("Booth not found");
  if (!booth.is_active) return fail("Open your booth for orders first.");
  if (expectsPayment(paymentKindOf(booth.payment)))
    return fail("This booth takes payment, so order from your booth page.");

  const available = parseMenuItems(booth.menu_items).filter((m) => m.available);
  if (available.length === 0) return fail("Add an available menu item first.");
  const requiredGroups = (m: MenuItem) =>
    (m.option_groups ?? []).filter((g) => g.multiple !== true);
  const item =
    available.find((m) => requiredGroups(m).length === 0) ?? available[0];
  const options: SelectedOption[] = [];
  for (const group of requiredGroups(item)) {
    const choice = group.choices[0];
    if (!choice) return fail("Add an item without required options first.");
    options.push({ group: group.label, choice: choice.label });
  }

  const { data, error } = await supabase.rpc("place_walkup_order", {
    p_booth_id: boothId,
    p_customer_name: TEST_CUSTOMER_NAME,
    p_items: [
      {
        menuItemId: item.id,
        name: item.name,
        quantity: item.minOrderQty ?? 1,
        ...(options.length > 0 ? { options } : {}),
      },
    ],
    p_paid: false,
    p_is_test: true,
  });
  if (error) {
    console.error("placeTestOrder failed", error.message);
    return fail("Could not place the test order. Please try again.");
  }

  const out = z.object({ order_number: z.string() }).safeParse(data);
  if (!out.success) return fail("Could not place the test order.");
  return ok({ orderNumber: out.data.order_number });
}
