// Deliberately NOT a "use server" file: an export of one is a client-callable
// Server Action, and the caller here has already established that paykit holds
// money for the order.

import { formatMoney } from "@merqo/ui";
import { vendorFacingOrderNumber } from "@/lib/daily-order-number";
import { notifyVendor } from "@/lib/merqo/customer-notify";
import { recordOpsEvent, type ServiceClient } from "@/lib/ops-events";
import { rateLimit } from "@/lib/rate-limit";

// Written only once the message has gone, so it is what "already told" means.
const SENT_CODE = "paid_after_cancel";
const UNSENT_CODE = "paid_after_cancel_unsent";

// Only long enough to cover calls in flight together: a longer lock would
// also block the retry after a failed send.
const LOCK_SECONDS = 60;

type CancelledOrder = {
  booth_id: string;
  order_number: string | null;
  total_cents: number;
  created_at: string;
};

async function orderLabel(
  supabase: ServiceClient,
  vendorId: string,
  order: CancelledOrder,
) {
  if (!order.order_number) return "a cancelled order";
  try {
    const shown = await vendorFacingOrderNumber(
      supabase,
      vendorId,
      order.booth_id,
      { orderNumber: order.order_number, createdAt: order.created_at },
    );
    return `cancelled order #${shown}`;
  } catch {
    // The stored number still finds the order; losing the alert would not.
    return `cancelled order #${order.order_number}`;
  }
}

/**
 * Tells the vendor, once per order, that money arrived for an order that is
 * cancelled. A failed send does not count: a later call tries again. Does nothing when the order is not cancelled. The caller must
 * know paykit holds a claimed or confirmed payment for it. Never throws.
 */
export async function alertIfPaidOrderCancelled(
  supabase: ServiceClient,
  orderId: string,
  vendorId: string,
): Promise<void> {
  try {
    const { data: order } = await supabase
      .from("orders")
      .select(
        "status, booth_id, order_number, total_cents, created_at, is_test",
      )
      .eq("id", orderId)
      .maybeSingle();
    if (order?.status !== "cancelled" || order.is_test) return;

    // The limiter stops two calls in flight together; the stored event stops
    // a call after a successful send.
    const first = await rateLimit(
      `paid-cancelled-alert:${orderId}`,
      1,
      LOCK_SECONDS,
    );
    if (!first) return;
    const { data: sent } = await supabase
      .from("ops_events")
      .select("ref")
      .eq("ref", orderId)
      .eq("code", SENT_CODE)
      .limit(1);
    if (sent && sent.length > 0) return;

    const label = await orderLabel(supabase, vendorId, order);
    const result = await notifyVendor(
      vendorId,
      `A payment of ${formatMoney(order.total_cents)} arrived for ${label}. Check your payments, you may need to refund the customer.`,
    );
    await recordOpsEvent(supabase, {
      vendorId,
      kind: "action_error",
      ref: orderId,
      code: result === "sent" ? SENT_CODE : UNSENT_CODE,
    });
  } catch (err) {
    console.error(
      "alertIfPaidOrderCancelled failed",
      err instanceof Error ? err.name : "unknown",
    );
  }
}
