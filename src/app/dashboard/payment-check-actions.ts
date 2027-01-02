"use server";

// The board's "Check payment" pop-up. PayKit owns the payment and its warnings;
// these actions prove the order is the caller's and pass the question on. The
// kit API knows no vendor session, so the checks in `ownPayment` are the
// security boundary: nothing reaches PayKit about an order that fails them.

import { z } from "zod";

import { uuidSchema } from "@/lib/schemas";
import { recordAudit } from "@/lib/audit";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import {
  getCheckoutByOrderRef,
  getCheckoutEvidence,
  sendVendorDecision,
} from "@/lib/paykit/client";
import { matchesOrder, reconcileOrder } from "@/lib/paykit/reconcile";
import { failWithIncident, loadOwnOrder } from "./order-action-helpers";

export type PaymentCheckView =
  | { state: "accepted" }
  | {
      state: "review";
      status: "pending" | "claimed";
      amountCents: number;
      proofUrl: string | null;
      amountMatch: boolean | null;
      warning: string | null;
    };

export type PaymentDecisionResult =
  | { success: true; started: boolean; refund?: string }
  | { success: false; error: string; changed?: true };

const UNREACHABLE = "Could not reach PayKit. Try again.";
const CHANGED = "The payment changed. Check it again.";
const CANCELLED =
  "This order was cancelled, so the payment can't be accepted. Refund the customer if they paid.";

// Cancelled while PayKit was deciding: the money is accepted by then.
const ACCEPTED_BUT_CANCELLED =
  "The payment was accepted, but this order has been cancelled. Refund the customer.";

const decisionSchema = z.object({
  decision: z.enum(["confirm", "decline"]),
  seenStatus: z.enum(["pending", "claimed"]),
});

async function ownPayment(orderId: string) {
  if (!uuidSchema.safeParse(orderId).success) return fail("Invalid order");

  const { order, userId } = await loadOwnOrder(orderId);
  if (!order || !userId) return fail("Order not found");

  const held = await getCheckoutByOrderRef(orderId);
  if (!held.ok)
    return fail(
      held.status === 404
        ? "PayKit has no payment for this order."
        : UNREACHABLE,
    );
  if (!matchesOrder(held.data, userId, order.total_cents))
    return failWithIncident(
      "paymentCheck",
      orderId,
      "This payment does not match the order.",
    );

  return ok({ order, userId, held: held.data });
}

/** What the pop-up shows. A payment PayKit already holds as confirmed is
 *  applied to the order here and reported as accepted. */
export async function loadPaymentCheck(
  orderId: string,
): Promise<ActionResult<{ check: PaymentCheckView }>> {
  const own = await ownPayment(orderId);
  if (!own.success) return own;
  const { held, order, userId } = own;

  if (held.status === "confirmed") {
    // reconcileOrder leaves a cancelled order alone, so this is not "accepted".
    if (order.status === "cancelled") return fail(CANCELLED);
    await reconcileOrder(orderId, userId);
    return ok({ check: { state: "accepted" as const } });
  }

  const evidence = await getCheckoutEvidence(held.transactionId);
  if (!evidence.ok) return fail(UNREACHABLE);

  return ok({
    check: {
      state: "review" as const,
      status: held.status,
      amountCents: held.amountCents,
      proofUrl: evidence.data.proofUrl,
      amountMatch: evidence.data.amountMatch,
      warning: evidence.data.acceptWarning,
    },
  });
}

function refusal(status: number | null): PaymentDecisionResult {
  if (status === 409)
    return { success: false, error: CHANGED, changed: true as const };
  if (status === 404) return fail("PayKit no longer has this payment.");
  if (status === 429)
    return fail("Too many tries. Wait a moment and try again.");
  return fail(UNREACHABLE);
}

/**
 * Accept or decline the payment. `seenStatus` is what the pop-up showed, so a
 * claim the customer undid (or made) since then is looked at again instead of
 * being decided blindly.
 */
export async function decidePayment(
  orderId: string,
  decision: "confirm" | "decline",
  seenStatus: "pending" | "claimed",
): Promise<PaymentDecisionResult> {
  const input = decisionSchema.safeParse({ decision, seenStatus });
  if (!input.success) return fail("Invalid decision");

  const own = await ownPayment(orderId);
  if (!own.success) return own;
  const { held, order, userId } = own;

  if (input.data.decision === "confirm" && order.status === "cancelled")
    return fail(CANCELLED);
  if (held.status !== "confirmed" && held.status !== input.data.seenStatus)
    return { success: false, error: CHANGED, changed: true };

  const result = await sendVendorDecision(
    held.transactionId,
    userId,
    input.data.decision,
  );
  if (!result.ok) return refusal(result.status);

  // Applies the new status at once. An "unknown" answer is still a success:
  // PayKit's callback repairs the order.
  await reconcileOrder(orderId, userId);
  // Its answer is what PayKit holds, not whether that reached the order, so
  // "started" is read off the order itself.
  const after = await loadOwnOrder(orderId);
  await recordAudit({
    admin_id: userId,
    action:
      input.data.decision === "confirm"
        ? "confirm_order_payment"
        : "decline_order_payment",
    target_id: orderId,
    detail: { from: order.payment_status },
  });

  const accepted = input.data.decision === "confirm";
  if (accepted && after.order?.status === "cancelled")
    return ok({ started: false, refund: ACCEPTED_BUT_CANCELLED });

  return ok({
    started:
      accepted &&
      order.status === "pending" &&
      after.order?.status === "preparing",
  });
}
