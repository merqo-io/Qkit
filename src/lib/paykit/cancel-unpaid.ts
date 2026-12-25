// Not a "use server" file, for the reason at the top of reconcile.ts: it
// cancels orders for whichever vendor it is given.

import { recordOrderStatusEvent } from "@/lib/audit";
import type { createServerClient } from "@/lib/supabase/server";
import { reconcileOrder } from "./reconcile";

type OrdersClient = Pick<
  Awaited<ReturnType<typeof createServerClient>>,
  "from"
>;

/** "kept" covers paid, claimed, unknown and an order that moved on meanwhile. */
export type UnpaidOutcome = "cancelled" | "kept" | "error";

/**
 * The one way the app cancels a pay-first order for non-payment: paykit is
 * asked first, and the cancel is written only if the order is still an
 * untouched unpaid QR order older than `cutoff`. Each order is cancelled
 * straight after its own check, to keep the gap in which a payment can arrive
 * short. `actor` is null when no person asked for it.
 */
export async function cancelIfUnpaid(
  supabase: OrdersClient,
  order: { id: string; vendorId: string },
  cutoff: string,
  actor: string | null,
): Promise<UnpaidOutcome> {
  // A paid or claimed order was just recorded as such; an unknown one is left
  // for a later run.
  if ((await reconcileOrder(order.id, order.vendorId)) !== "unpaid")
    return "kept";

  const { data: swept, error } = await supabase
    .from("orders")
    .update({ status: "cancelled", cancel_reason: "unpaid" })
    .eq("id", order.id)
    .eq("payment_status", "pending")
    .eq("source", "qr")
    .eq("status", "pending")
    .lt("created_at", cutoff)
    .select("id");
  if (error) {
    console.error("unpaid order cancel failed", error.message);
    return "error";
  }
  if (!swept || swept.length === 0) return "kept";
  // Log the real column transition. No admin_audit entry: this is an
  // automatic sweep, not a deliberate vendor decision.
  await recordOrderStatusEvent({
    order_id: order.id,
    from_status: "pending",
    to_status: "cancelled",
    actor,
  });
  return "cancelled";
}
