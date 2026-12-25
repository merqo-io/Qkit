// Deliberately NOT a "use server" file, for the reason at the top of
// src/app/o/[code]/notify.ts: every export of one is a client-callable Server
// Action, and these write payment state with the service-role client. Called by
// the paykit callback route and by the board's payment actions, which pass the
// signed-in vendor.

import {
  finalizePaidOrder,
  writePaidMirror,
} from "@/app/order/[boothId]/[orderNumber]/finalize-paid-order";
import { notifyPrintkit } from "@/app/o/[code]/notify";
import { recordOrderStatusEvent } from "@/lib/audit";
import { recordOpsEvent, type ServiceClient } from "@/lib/ops-events";
import { rateLimit } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase/server";
import { alertIfPaidOrderCancelled } from "./cancelled-payment-alert";
import { getCheckoutByOrderRef, type CheckoutLookup } from "./client";

// A vendor's tap or poll waits on this, so it is shorter than the default.
const LOOKUP_TIMEOUT_MS = 3_000;

// The body of paykit's 404 when it holds no checkout for the order. Any other
// 404 (a wrong URL, a missing deployment) says nothing about the money.
const NO_CHECKOUT_ERROR = "Not found";

type PayableOrder = {
  id: string;
  booth_id: string;
  status: string;
  order_number: string | null;
  payment_status: string;
  total_cents: number;
};

type PayableBooth = { vendorId: string; requiresArrival: boolean };

export type ApplyOutcome = "applied" | "unavailable";

/** Where one order's payment stands at paykit, as far as qkit may act on it. */
export type PaymentCheck =
  /** paykit holds a confirmed payment. */
  | "confirmed"
  /** paykit holds a claim. */
  | "claimed"
  /** paykit answered that no money has been sent. */
  | "unpaid"
  /** paykit did not answer, its payment is another order's, or qkit could not
   *  read the order: nothing is known. */
  | "unknown";

export function matchesOrder(
  held: CheckoutLookup,
  vendorId: string,
  totalCents: number,
): boolean {
  return held.vendorId === vendorId && held.amountCents === totalCents;
}

// One guarded write confirms and starts together, so a failure leaves the order unconfirmed and a retry still starts it.
async function confirmAndStart(
  supabase: ServiceClient,
  orderId: string,
  confirmedAt: string | null,
) {
  const { data, error } = await supabase
    .from("orders")
    .update({
      payment_status: "confirmed",
      status: "preparing",
      paid_at: confirmedAt ?? new Date().toISOString(),
    })
    .eq("id", orderId)
    .eq("status", "pending")
    .neq("payment_status", "confirmed")
    .select("id");
  if (error) {
    console.error(
      "paykit payment-status callback: start failed",
      error.message,
    );
    return "error";
  }
  if (!data || data.length === 0) return "noop";
  await recordOrderStatusEvent({
    order_id: orderId,
    from_status: "pending",
    to_status: "preparing",
    actor: null,
  });
  return "started";
}

// Starts only on the transition to confirmed, so a repeat or a vendor undo never restarts.
function startsOnThisChange(
  order: PayableOrder,
  requiresArrival: boolean,
  status: string,
) {
  return (
    status === "confirmed" &&
    order.payment_status !== "confirmed" &&
    order.status === "pending" &&
    !requiresArrival
  );
}

// Numbers the order as a claim first, so a failure before the guarded start leaves it unconfirmed.
async function startPaidOrder(
  supabase: ServiceClient,
  order: PayableOrder,
  payment: { status: "claimed" | "confirmed"; confirmedAt: string | null },
): Promise<ApplyOutcome> {
  let orderNumber = order.order_number;
  if (!orderNumber) {
    const finalized = await finalizePaidOrder(
      { id: order.id, boothId: order.booth_id },
      { status: "claimed" },
    );
    if (!finalized.ok) return "unavailable";
    orderNumber = finalized.orderNumber;
  }
  const result = await confirmAndStart(supabase, order.id, payment.confirmedAt);
  if (result === "error") return "unavailable";
  if (result === "noop") await writePaidMirror(supabase, order.id, payment);
  else await notifyPrintkit(order.booth_id, orderNumber);
  return "applied";
}

async function applyMoney(
  supabase: ServiceClient,
  order: PayableOrder,
  payment: { status: "claimed" | "confirmed"; confirmedAt: string | null },
  requiresArrival: boolean,
): Promise<ApplyOutcome> {
  // The food is already handed over: no number, alert, start or print.
  if (order.status === "completed") {
    await writePaidMirror(supabase, order.id, payment);
    return "applied";
  }

  if (startsOnThisChange(order, requiresArrival, payment.status)) {
    return startPaidOrder(supabase, order, payment);
  }

  if (order.order_number) {
    await writePaidMirror(supabase, order.id, payment);
    if (payment.status === "confirmed")
      await notifyPrintkit(order.booth_id, order.order_number);
    return "applied";
  }

  const finalized = await finalizePaidOrder(
    { id: order.id, boothId: order.booth_id },
    payment,
  );
  return finalized.ok ? "applied" : "unavailable";
}

/**
 * Applies the status paykit holds to one live, payment-taking order whose
 * transaction has passed `matchesOrder`. Safe to repeat and to run twice at
 * once: the start is one guarded write, the mirror only moves forward, and
 * numbering, the vendor alert and printing each refuse a second go.
 */
export async function applyPaykitStatus(
  supabase: ServiceClient,
  order: PayableOrder,
  held: CheckoutLookup,
  booth: PayableBooth,
): Promise<ApplyOutcome> {
  if (held.status === "pending") {
    const { error } = await supabase
      .from("orders")
      .update({ payment_status: "pending" })
      .eq("id", order.id)
      .eq("payment_status", "claimed")
      .neq("status", "cancelled");
    if (error) {
      console.error(
        "paykit payment-status callback: revert failed",
        error.message,
      );
      return "unavailable";
    }
    return "applied";
  }

  const outcome = await applyMoney(
    supabase,
    order,
    { status: held.status, confirmedAt: held.confirmedAt },
    booth.requiresArrival,
  );
  // A cancel can land between the caller's read and these writes.
  await alertIfPaidOrderCancelled(supabase, order.id, booth.vendorId);
  return outcome;
}

// The caller polls, so a lasting mismatch is recorded once an hour, not each run.
async function recordMismatch(
  supabase: ServiceClient,
  vendorId: string,
  orderId: string,
) {
  console.error(
    "paykit reconcile: transaction does not match the order",
    orderId,
  );
  if (!(await rateLimit(`paykit-mismatch:${orderId}`, 1, 3_600))) return;
  await recordOpsEvent(supabase, {
    vendorId,
    kind: "webhook_rejected",
    ref: orderId,
    code: "transaction_mismatch",
  });
}

async function readOwnOrder(
  supabase: ServiceClient,
  orderId: string,
  vendorId: string,
) {
  const { data: order } = await supabase
    .from("orders")
    .select("id, booth_id, status, order_number, payment_status, total_cents")
    .eq("id", orderId)
    .maybeSingle();
  if (!order) return null;
  const { data: booth } = await supabase
    .from("booths")
    .select("vendor_id, requires_arrival_confirm")
    .eq("id", order.booth_id)
    .maybeSingle();
  if (booth?.vendor_id !== vendorId) return null;
  return { order, requiresArrival: booth.requires_arrival_confirm === true };
}

// A claim or unclaim that lands during the lookup must not be undone by the
// older answer, so "pending" only applies to an order already read as claimed.
function needsWrite(order: PayableOrder, held: CheckoutLookup) {
  if (order.status === "cancelled") return false;
  if (order.payment_status === "not_required") return false;
  if (held.status === "pending") return order.payment_status === "claimed";
  return held.status !== order.payment_status || !order.order_number;
}

/**
 * Reads what paykit holds for one of `vendorId`'s orders and applies it: the
 * repair for a callback that never arrived. It never creates a checkout, and a
 * 404 leaves the order alone. With `onlyMoney`, a claim or confirmation is
 * written but a claim is never cleared. The result is what paykit holds even when applying it failed, so
 * a caller deciding whether to cancel stays on the safe side. Never throws.
 */
export async function reconcileOrder(
  orderId: string,
  vendorId: string,
  options: { onlyMoney?: boolean } = {},
): Promise<PaymentCheck> {
  let check: PaymentCheck = "unknown";
  try {
    const supabase = await createServiceClient();
    const own = await readOwnOrder(supabase, orderId, vendorId);
    if (!own) return check;

    const held = await getCheckoutByOrderRef(orderId, LOOKUP_TIMEOUT_MS);
    if (!held.ok) {
      const noCheckout =
        held.status === 404 && held.error === NO_CHECKOUT_ERROR;
      return noCheckout ? "unpaid" : check;
    }

    const answer = held.data.status === "pending" ? "unpaid" : held.data.status;
    if (!matchesOrder(held.data, vendorId, own.order.total_cents)) {
      await recordMismatch(supabase, vendorId, orderId);
      return answer === "unpaid" ? answer : check;
    }

    check = answer;
    if (options.onlyMoney && check === "unpaid") return check;
    if (needsWrite(own.order, held.data))
      await applyPaykitStatus(supabase, own.order, held.data, {
        vendorId,
        requiresArrival: own.requiresArrival,
      });
    return check;
  } catch (err) {
    console.error(
      "paykit reconcile failed",
      orderId,
      err instanceof Error ? err.name : "unknown",
    );
    return check;
  }
}
