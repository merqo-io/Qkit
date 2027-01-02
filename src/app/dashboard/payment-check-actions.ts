"use server";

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
  | { state: "accepted"; amountCents: number; lagging?: true }
  | {
      state: "review";
      status: "pending" | "claimed";
      claimedAt: string | null;
      amountCents: number;
      proofUrl: string | null;
      amountMatch: boolean | null;
      warning: string | null;
    };

export type PaymentDecisionResult =
  | {
      success: true;
      started: boolean;
      refund?: string;
      lagging?: true;
      cancelled?: true;
    }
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
  seenClaimedAt: z.string().nullable(),
});

// Check payment pop-up. The kit API knows no vendor session, so `ownPayment` is
// the security boundary: nothing reaches PayKit about an order that fails it.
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
    if (order.status === "cancelled") return fail(CANCELLED);
    const now = await reconcileOrder(orderId, userId);
    if (now === "claimed" || now === "unpaid") return fail(CHANGED);
    const mirror = await loadOwnOrder(orderId);
    if (mirror.order?.status === "cancelled") return fail(CANCELLED);
    return ok({
      check: {
        state: "accepted" as const,
        amountCents: held.amountCents,
        ...(mirror.order?.payment_status !== "confirmed" && {
          lagging: true as const,
        }),
      },
    });
  }

  const evidence = await getCheckoutEvidence(held.transactionId);
  if (!evidence.ok) return fail(UNREACHABLE);

  return ok({
    check: {
      state: "review" as const,
      status: held.status,
      claimedAt: held.claimedAt,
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

// `seenStatus` and `seenClaimedAt` are what the pop-up showed, so a claim made,
// undone or made again since is looked at again instead of being decided blindly.
export async function decidePayment(
  orderId: string,
  decision: "confirm" | "decline",
  seenStatus: "pending" | "claimed",
  seenClaimedAt: string | null,
): Promise<PaymentDecisionResult> {
  const input = decisionSchema.safeParse({
    decision,
    seenStatus,
    seenClaimedAt,
  });
  if (!input.success) return fail("Invalid decision");

  const own = await ownPayment(orderId);
  if (!own.success) return own;
  const { held, order, userId } = own;

  if (input.data.decision === "confirm" && order.status === "cancelled")
    return fail(CANCELLED);
  if (
    held.status !== "confirmed" &&
    (held.status !== input.data.seenStatus ||
      held.claimedAt !== input.data.seenClaimedAt)
  )
    return { success: false, error: CHANGED, changed: true };

  const result = await sendVendorDecision(
    held.transactionId,
    userId,
    input.data.decision,
  );
  if (!result.ok) return refusal(result.status);
  const accepted = input.data.decision === "confirm";
  const wanted = accepted ? "confirmed" : "pending";
  if (result.data.status !== wanted)
    return { success: false, error: CHANGED, changed: true };

  await reconcileOrder(orderId, userId);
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

  return ok(outcome(accepted, order.status, after.order));
}

// What to tell the vendor, read off the order itself: reconcileOrder answers
// with what PayKit holds even when applying it failed.
function outcome(
  accepted: boolean,
  before: string,
  after: { status: string; payment_status: string } | null,
) {
  if (after?.status === "cancelled")
    return accepted
      ? { started: false, refund: ACCEPTED_BUT_CANCELLED }
      : { started: false, cancelled: true as const };
  if (after?.payment_status !== (accepted ? "confirmed" : "pending"))
    return { started: false, lagging: true as const };
  return {
    started: accepted && before === "pending" && after.status === "preparing",
  };
}
