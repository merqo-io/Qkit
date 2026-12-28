"use server";

import { fail, ok } from "@/lib/action-result";
import {
  orderStatusSchema,
  paymentStatusSchema,
  uuidSchema,
} from "@/lib/schemas";
import { ADVANCE, buildAdvancePatch } from "@/lib/orders";
import { notifyPrintkit, type PrintOutcome } from "@/app/o/[code]/notify";
import { recordAudit, recordOrderStatusEvent } from "@/lib/audit";
import type { OrderStatus, PaymentStatus } from "@/lib/types";
import type { ActionResult } from "@/lib/action-result";
import { nudgeStockkitSales } from "@/lib/stockkit-nudge";
import {
  failWithIncident,
  loadOwnOrder,
  notifyOrderReady,
} from "./order-action-helpers";
import type { StatusResult } from "./order-action-helpers";

/**
 * Advance an order to its next state (preparing→ready→completed), stamping the
 * transition timestamp. The next state is derived server-side from the order's
 * current status — the client never dictates it. Rejects an order with no legal
 * forward move (e.g. already terminal).
 */
export async function advanceOrder(
  orderId: string,
  expectedStatus?: OrderStatus,
): Promise<StatusResult> {
  if (
    !uuidSchema.safeParse(orderId).success ||
    (expectedStatus !== undefined &&
      !orderStatusSchema.safeParse(expectedStatus).success)
  )
    return fail("Invalid order");

  const { supabase, order, userId } = await loadOwnOrder(orderId);
  if (!supabase || !order) return fail("Order not found");

  // A stale Mark Ready tap must never complete an order another device made ready.
  if (expectedStatus !== undefined && order.status !== expectedStatus)
    return fail("Order changed. Please refresh.");

  const adv = ADVANCE[order.status];
  if (!adv) return fail("Order can't be advanced");

  // Guard on the status we read: if a concurrent action (e.g. a cancel) moved
  // the order meanwhile, the UPDATE matches 0 rows instead of blindly advancing
  // by id — which could otherwise resurrect a cancelled order into revenue+stock.
  const { data: rows, error } = await supabase
    .from("orders")
    .update(buildAdvancePatch(adv.next, new Date().toISOString()))
    .eq("id", orderId)
    .eq("status", order.status)
    .select("id");
  if (error) {
    console.error("advanceOrder failed", error.message);
    return failWithIncident("advanceOrder", orderId, "Failed to update order");
  }
  if (!rows || rows.length === 0) return fail("Order changed. Please refresh.");

  if (userId) {
    await recordOrderStatusEvent({
      order_id: orderId,
      from_status: order.status,
      to_status: adv.next,
      actor: userId,
    });
    await recordAudit({
      admin_id: userId,
      action: "advance_order_status",
      target_id: orderId,
      detail: { from: order.status, to: adv.next },
    });
  }

  if (adv.next === "completed" && userId && !order.is_test)
    nudgeStockkitSales(userId);
  if (adv.next === "ready")
    await notifyOrderReady(supabase, orderId, userId, order);
  if (adv.next === "preparing" && order.order_number)
    await notifyPrintkit(order.booth_id, order.order_number);

  return ok({ status: adv.next });
}

/**
 * Step an order back one stage ("Move back" in the card menu). `revertFrom` must be the legal ADVANCE target of
 * `revertTo` — the client can't use this to jump an order to an arbitrary
 * status, only to walk back the single transition it just made.
 * Payment confirmation is independent and is never reverted by this action.
 */
export async function revertOrderAdvance(
  orderId: string,
  revertTo: OrderStatus,
  revertFrom: OrderStatus,
  prevPaymentStatus: PaymentStatus,
): Promise<StatusResult> {
  if (!uuidSchema.safeParse(orderId).success) return fail("Invalid order");
  if (
    !orderStatusSchema.safeParse(revertTo).success ||
    !orderStatusSchema.safeParse(revertFrom).success ||
    !paymentStatusSchema.safeParse(prevPaymentStatus).success
  )
    return fail("Not a valid undo");
  if (ADVANCE[revertTo]?.next !== revertFrom) return fail("Not a valid undo");

  const { supabase, order, userId } = await loadOwnOrder(orderId);
  if (!supabase || !order) return fail("Order not found");

  const patch: {
    status: OrderStatus;
    ready_at?: string | null;
    completed_at?: null;
    auto_completed?: false;
  } = { status: revertTo };
  if (revertFrom === "ready") patch.ready_at = null;
  if (revertFrom === "completed") {
    patch.completed_at = null;
    // Back at ready the order gets a fresh timer, or the auto-clear sweep
    // would complete it again at once.
    patch.ready_at = new Date().toISOString();
    patch.auto_completed = false;
  }

  // Guard on the status we read: if something else moved the order during
  // the tap (e.g. another device advanced it further), this becomes
  // a no-op refresh prompt instead of clobbering that concurrent change.
  const { data: rows, error } = await supabase
    .from("orders")
    .update(patch)
    .eq("id", orderId)
    .eq("status", revertFrom)
    .select("id");
  if (error) {
    console.error("revertOrderAdvance failed", error.message);
    return failWithIncident("revertOrderAdvance", orderId, "Failed to undo");
  }
  if (!rows || rows.length === 0) return fail("Order changed. Please refresh.");

  if (userId) {
    await recordOrderStatusEvent({
      order_id: orderId,
      from_status: revertFrom,
      to_status: revertTo,
      actor: userId,
    });
    await recordAudit({
      admin_id: userId,
      action: "revert_order_advance",
      target_id: orderId,
      detail: { from: revertFrom, to: revertTo },
    });
  }

  return ok({ status: revertTo });
}

/**
 * Restore an order the auto-clear sweep completed prematurely back to
 * 'ready'. Deliberately narrower than revertOrderAdvance — this is a fresh
 * page load with no client-held prior state (the completed-orders history
 * page, not the live board's short undo window) — and only ever applies to
 * a sweep-driven completion (auto_completed=true), never a vendor's own
 * manual "Mark Picked Up" tap. Restamps ready_at to now — without this, the
 * restored order still carries its original (pre-sweep) ready_at and the
 * very next sweepReadyOrders poll would immediately re-complete it, making
 * the restore a no-op in practice.
 */
export async function restoreAutoCompleted(
  orderId: string,
): Promise<StatusResult> {
  if (!uuidSchema.safeParse(orderId).success) return fail("Invalid order");

  const { supabase, order, userId } = await loadOwnOrder(orderId);
  if (!supabase || !order) return fail("Order not found");
  if (order.status !== "completed" || !order.auto_completed)
    return fail("This order can't be restored");

  const { data: rows, error } = await supabase
    .from("orders")
    .update({
      status: "ready",
      ready_at: new Date().toISOString(),
      completed_at: null,
      auto_completed: false,
    })
    .eq("id", orderId)
    .eq("status", "completed")
    .select("id");
  if (error) {
    console.error("restoreAutoCompleted failed", error.message);
    return failWithIncident(
      "restoreAutoCompleted",
      orderId,
      "Failed to restore order",
    );
  }
  if (!rows || rows.length === 0) return fail("Order changed. Please refresh.");

  if (userId) {
    await recordOrderStatusEvent({
      order_id: orderId,
      from_status: "completed",
      to_status: "ready",
      actor: userId,
    });
    await recordAudit({
      admin_id: userId,
      action: "restore_completed_order",
      target_id: orderId,
      detail: { from: "completed", to: "ready" },
    });
  }

  return ok({ status: "ready" });
}

type PrintProblem = Exclude<
  Extract<PrintOutcome, { reason: string }>["reason"],
  "already_queued"
>;

// What the vendor is told for every outcome that leaves no label on its way.
const PRINT_PROBLEMS: Record<PrintProblem, string> = {
  printing_off:
    "Printing is off for this booth. Turn it on in the booth settings.",
  no_plan:
    "Order labels are not included in your plan. Change plan from your merqo account.",
  not_entitled:
    "PrintKit says your plan does not include labels. Change plan from your merqo account.",
  order_closed: "This order is cancelled or completed, so no label was sent.",
  test_order: "Test orders don't print labels.",
  not_printable:
    "This order can't print yet. Confirm payment or start it first.",
  nothing_to_print: "This order has no items to print.",
  invalid_items:
    "This order's items can't be put on labels. Write this one by hand.",
  unreachable: "Could not reach PrintKit. Try again in a minute.",
  refused_again:
    "PrintKit would not take this label again. Reprint it from PrintKit's History.",
  expired: "This label is too old to reprint.",
  error: "Could not send the label. Try again in a minute.",
};

type PrintResult = ActionResult<{ notice?: string }>;

function printResult(outcome: PrintOutcome): PrintResult {
  if (outcome.status === "retried")
    return ok({
      notice:
        "Asked PrintKit again. If no label comes out, reprint it from PrintKit's History.",
    });
  if (outcome.status === "printed")
    return ok({ notice: "PrintKit says this label already printed." });
  // A label already on its way is what the vendor asked for.
  if (outcome.status === "queued" || outcome.reason === "already_queued")
    return ok();
  return fail(PRINT_PROBLEMS[outcome.reason]);
}

/**
 * Send an order's label to the printer. A failed label is requeued in printkit.
 * Otherwise printkit dedupes on the order, so only a label that never reached
 * it is sent; one it already holds counts as success.
 */
export async function reprintLabel(orderId: string): Promise<PrintResult> {
  if (!uuidSchema.safeParse(orderId).success) return fail("Invalid order");

  const { supabase, order } = await loadOwnOrder(orderId);
  if (!supabase || !order) return fail("Order not found");
  if (!order.order_number) return fail("Order not found");

  return printResult(
    await notifyPrintkit(order.booth_id, order.order_number, { requeue: true }),
  );
}
