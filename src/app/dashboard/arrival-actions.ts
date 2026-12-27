"use server";

import { fail, ok } from "@/lib/action-result";
import { uuidSchema } from "@/lib/schemas";
import { readArrivalMethods } from "@/lib/arrival-method";
import { recordAudit, recordOrderStatusEvent } from "@/lib/audit";
// eslint-disable-next-line no-restricted-imports -- arrived_at is service-role write only (0147); ownership is proven by loadOwnOrder first
import { createServiceClient } from "@/lib/supabase/server";
import type { OrderStatus } from "@/lib/types";
import { failWithIncident, loadOwnOrder } from "./order-action-helpers";
import type { StatusResult } from "./order-action-helpers";

const CHANGED = "Order changed. Please refresh.";

/**
 * "Customer is here": staff check a customer in when the counter scan does not
 * work. Only for a booth on the 'qr_scan' method, and only for an order whose
 * payment is verified or not needed. It makes the same move as the customer's
 * own confirmArrival, so no label is printed here: on a print booth the order
 * stops at 'confirmed' and Start prints it.
 */
export async function checkInCustomer(orderId: string): Promise<StatusResult> {
  if (!uuidSchema.safeParse(orderId).success) return fail("Invalid order");

  const { supabase, order, userId } = await loadOwnOrder(orderId);
  if (!supabase || !order) return fail("Order not found");

  const [{ data: booth }, methods] = await Promise.all([
    supabase
      .from("booths")
      .select("requires_arrival_confirm, print_enabled")
      .eq("id", order.booth_id)
      .maybeSingle(),
    readArrivalMethods(supabase, [order.booth_id]),
  ]);
  if (
    !booth?.requires_arrival_confirm ||
    methods?.[order.booth_id] !== "qr_scan"
  )
    return fail("This booth does not check customers in from the board.");

  const next: OrderStatus = booth.print_enabled ? "confirmed" : "preparing";
  const service = await createServiceClient();
  const { data: rows, error } = await service
    .from("orders")
    .update({ status: next, arrived_at: new Date().toISOString() })
    .eq("id", orderId)
    .eq("booth_id", order.booth_id)
    .eq("status", "pending")
    // In the write's own filter, so a payment un-confirmed meanwhile cannot
    // slip through.
    .in("payment_status", ["confirmed", "not_required"])
    .select("id");
  if (error) {
    console.error("checkInCustomer failed", error.message);
    return failWithIncident(
      "checkInCustomer",
      orderId,
      "Failed to update order",
    );
  }
  if (!rows || rows.length === 0) return unmovedResult(orderId);

  if (userId) {
    await recordOrderStatusEvent({
      order_id: orderId,
      from_status: "pending",
      to_status: next,
      actor: userId,
    });
    await recordAudit({
      admin_id: userId,
      action: "advance_order_status",
      target_id: orderId,
      detail: { from: "pending", to: next },
    });
  }
  return ok({ status: next });
}

// The write matched no row. The customer's own scan may have got there first,
// which is what staff wanted anyway.
async function unmovedResult(orderId: string): Promise<StatusResult> {
  const { order } = await loadOwnOrder(orderId);
  if (!order) return fail(CHANGED);
  if (order.status !== "pending" && order.status !== "cancelled")
    return ok({ status: order.status });
  if (
    order.status === "pending" &&
    (order.payment_status === "pending" || order.payment_status === "claimed")
  )
    return fail("Check the payment first, then check the customer in.");
  return fail(CHANGED);
}
