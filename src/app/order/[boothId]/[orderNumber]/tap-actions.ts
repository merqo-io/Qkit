"use server";

// eslint-disable-next-line no-restricted-imports -- anonymous customer flow; the order token is the credential
import { createServiceClient } from "@/lib/supabase/server";
import { parseOrderRef } from "@/lib/schemas";
import { fail, ok, type ActionResult } from "@/lib/action-result";

/**
 * Counts a customer's tap on the Telegram ready message's status link. Only
 * touches the row notifyOrderReady already wrote (no row, no-op), and keeps
 * the first tap time. The access token authorizes it, as on every customer
 * status action.
 */
export async function recordReadyTap(
  boothId: string,
  orderNumber: string,
  token: string,
): Promise<ActionResult> {
  if (!parseOrderRef(boothId, orderNumber, token).ok)
    return fail("Invalid order");

  const supabase = await createServiceClient();
  const { data: order } = await supabase
    .from("orders")
    .select("id")
    .eq("booth_id", boothId)
    .eq("order_number", orderNumber)
    .eq("access_token", token)
    .maybeSingle();
  if (!order) return fail("Invalid order");

  const { data: row } = await supabase
    .from("order_ready_notifications")
    .select("tap_count, first_tapped_at")
    .eq("order_id", order.id)
    .maybeSingle();
  if (!row) return ok();

  // Guarded on the count we read so two simultaneous taps cannot both write
  // the same total.
  const { error } = await supabase
    .from("order_ready_notifications")
    .update({
      tap_count: row.tap_count + 1,
      first_tapped_at: row.first_tapped_at ?? new Date().toISOString(),
    })
    .eq("order_id", order.id)
    .eq("tap_count", row.tap_count);
  if (error) {
    console.error("recordReadyTap failed", error.message);
    return fail("Could not record tap");
  }
  return ok();
}
