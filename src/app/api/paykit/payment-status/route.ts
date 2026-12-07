import { NextResponse } from "next/server";
import { z } from "zod";
import { uuidSchema } from "@/lib/schemas";
import { createServiceClient } from "@/lib/supabase/server";
import { paykitCallbackBearerOk } from "@/lib/qkit-paykit-auth";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import {
  getCheckoutByOrderRef,
  type CheckoutLookup,
} from "@/lib/paykit/client";
import {
  finalizePaidOrder,
  writePaidMirror,
} from "@/app/order/[boothId]/[orderNumber]/finalize-paid-order";
import { notifyPrintkit } from "@/app/o/[code]/notify";
import { recordOpsEvent, recordOrderIncident } from "@/lib/ops-events";
import { recordOrderStatusEvent } from "@/lib/audit";

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

// Only order_ref is read; the status applied is what paykit answers with when asked.
const bodySchema = z.object({ order_ref: uuidSchema });

type CallbackOrder = {
  id: string;
  booth_id: string;
  status: string;
  order_number: string | null;
  payment_status: string;
  total_cents: number;
};

function unavailable() {
  return NextResponse.json({ error: "Upstream unavailable" }, { status: 503 });
}

function conflict(error: string) {
  return NextResponse.json({ error }, { status: 409 });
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
function startsOnThisCallback(
  order: CallbackOrder,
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
  order: CallbackOrder,
  payment: { status: "claimed" | "confirmed"; confirmedAt: string | null },
) {
  let orderNumber = order.order_number;
  if (!orderNumber) {
    const finalized = await finalizePaidOrder(
      { id: order.id, boothId: order.booth_id },
      { status: "claimed" },
    );
    if (!finalized.ok) return unavailable();
    orderNumber = finalized.orderNumber;
  }
  const result = await confirmAndStart(supabase, order.id, payment.confirmedAt);
  if (result === "error") return unavailable();
  if (result === "noop") await writePaidMirror(supabase, order.id, payment);
  else await notifyPrintkit(order.booth_id, orderNumber);
  return NextResponse.json({ ok: true });
}

// Applies the status paykit holds to one live, payment-taking order.
async function applyPaykitStatus(
  supabase: ServiceClient,
  order: CallbackOrder,
  held: CheckoutLookup,
  requiresArrival: boolean,
) {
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
      return unavailable();
    }
    return NextResponse.json({ ok: true });
  }

  const payment = { status: held.status, confirmedAt: held.confirmedAt };
  if (startsOnThisCallback(order, requiresArrival, payment.status)) {
    return startPaidOrder(supabase, order, payment);
  }

  if (order.order_number) {
    await writePaidMirror(supabase, order.id, payment);
    if (payment.status === "confirmed")
      await notifyPrintkit(order.booth_id, order.order_number);
    return NextResponse.json({ ok: true });
  }

  const finalized = await finalizePaidOrder(
    { id: order.id, boothId: order.booth_id },
    payment,
  );
  if (!finalized.ok) return unavailable();
  return NextResponse.json({ ok: true });
}

async function readBody(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 },
    );
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success)
    return NextResponse.json({ error: "Invalid order_ref" }, { status: 400 });
  return parsed.data;
}

/**
 * Logs a call with a wrong secret against the vendor that owns the named
 * order. The order_ref is unverified, so the vendor comes from qkit's own
 * tables and a separate limiter caps the reads an unauthenticated caller
 * can cause. A body without a usable order_ref records nothing.
 */
async function recordRejectedSecret(request: Request) {
  const allowed = await rateLimit(
    `paykit-payment-status-rejected:${clientIp(request.headers)}`,
    20,
    60,
  );
  if (!allowed) return;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return;
  await recordOrderIncident(
    "webhook_rejected",
    parsed.data.order_ref,
    "signature_invalid",
  );
}

/**
 * paykit calls this after a payment's status changes. The body is a hint
 * that something changed for one order; what changed is read back from
 * paykit. Nothing is applied unless paykit can be reached and the
 * transaction it holds matches this order's vendor and total.
 */
export async function POST(request: Request) {
  if (!paykitCallbackBearerOk(request)) {
    await recordRejectedSecret(request);
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // The secret is the real gate. This blunts a leaked one: every accepted
  // call costs a request to paykit.
  const allowed = await rateLimit(
    `paykit-payment-status:${clientIp(request.headers)}`,
    120,
    60,
  );
  if (!allowed)
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  const body = await readBody(request);
  if (body instanceof NextResponse) return body;

  const supabase = await createServiceClient();
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("id, booth_id, status, order_number, payment_status, total_cents")
    .eq("id", body.order_ref)
    .maybeSingle();
  if (orderError) {
    console.error(
      "paykit payment-status callback: order read failed",
      orderError.message,
    );
    return unavailable();
  }
  if (!order)
    return NextResponse.json({ error: "Order not found" }, { status: 404 });

  // No vendor is signed in, so the vendor of record owns the order's booth.
  const { data: booth, error: boothError } = await supabase
    .from("booths")
    .select("vendor_id, requires_arrival_confirm")
    .eq("id", order.booth_id)
    .maybeSingle();
  if (boothError) {
    console.error(
      "paykit payment-status callback: booth read failed",
      boothError.message,
    );
    return unavailable();
  }
  if (!booth?.vendor_id)
    return NextResponse.json({ error: "Order not found" }, { status: 404 });

  // A plain lookup, never transactionIdForOrder: that helper creates a
  // checkout when paykit has none, and a callback must not create anything.
  const held = await getCheckoutByOrderRef(order.id);
  if (!held.ok) {
    console.error(
      "paykit payment-status callback: lookup failed",
      held.status,
      held.error,
    );
    if (held.status !== 404) return unavailable();
    await recordOpsEvent(supabase, {
      vendorId: booth.vendor_id,
      kind: "webhook_rejected",
      ref: order.id,
      code: "transaction_missing",
    });
    return conflict("paykit holds no payment for this order");
  }
  if (
    held.data.vendorId !== booth.vendor_id ||
    held.data.amountCents !== order.total_cents
  ) {
    console.error(
      "paykit payment-status callback: transaction does not match the order",
      order.id,
    );
    await recordOpsEvent(supabase, {
      vendorId: booth.vendor_id,
      kind: "webhook_rejected",
      ref: order.id,
      code: "transaction_mismatch",
    });
    return conflict("Payment does not match this order");
  }

  if (order.status === "cancelled") {
    console.error(
      "paykit payment-status callback: cancelled order left unchanged",
      order.id,
      held.data.status,
    );
    return NextResponse.json({ ok: true, ignored: "cancelled" });
  }
  if (order.payment_status === "not_required") {
    console.error(
      "paykit payment-status callback: order does not take payment",
      order.id,
      held.data.status,
    );
    return NextResponse.json({ ok: true, ignored: "not_required" });
  }

  return applyPaykitStatus(
    supabase,
    order,
    held.data,
    booth.requires_arrival_confirm === true,
  );
}
