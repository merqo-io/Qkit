"use server";
import { z } from "zod";
import { createServerClient } from "@/lib/supabase/server";
// eslint-disable-next-line no-restricted-imports -- preview_discount is service_role only; the booth is first read through the vendor's own session
import { createServiceClient } from "@/lib/supabase/server";
import {
  discountCodeInputSchema,
  discountErrorMessage,
  previewLinesSchema,
} from "@/lib/discount";
import {
  placeOrderSchema,
  type PlaceOrderInput,
  uuidSchema,
} from "@/lib/schemas";
import { paymentReferenceForOrder } from "@/lib/payment-reference";
import { createCheckout } from "@/lib/paykit/client";
import { notifyPrintkit } from "@/app/o/[code]/notify";
import { paymentDeadline } from "@/lib/orders";
import { fail, ok, type ActionResult } from "@/lib/action-result";

/**
 * What the walk-up dialog needs to collect payment for an order it has just
 * placed unpaid: the server-priced amount and paykit's transaction, which the
 * counter view is keyed on. `transactionId` is null when paykit could not be
 * reached; the ticket still carries its own "Review payment" link.
 */
export interface WalkupPayment {
  orderId: string;
  amountCents: number;
  transactionId: string | null;
}

type Result = ActionResult<{
  orderNumber: string;
  accessToken: string;
  // The order was placed by an earlier send of the same key, so nothing typed
  // since then is on it. `cancelled` is only ever true for such a replay.
  replayed?: boolean;
  cancelled?: boolean;
  payment: WalkupPayment | null;
}>;

/**
 * The payment still owed on a walk-up order that was just placed, or null
 * when there is nothing to collect (the booth takes no payment, the order is
 * free or cancelled, or staff already marked it paid). Runs after the order exists, so it
 * never throws and never fails the placement: a miss here only means the
 * dialog skips its payment step and the ticket keeps its own "Review payment".
 */
async function pendingPayment(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  boothId: string,
  accessToken: string,
): Promise<WalkupPayment | null> {
  try {
    // RLS scopes this to the caller's own orders. The token is the one the
    // RPC handed back a moment ago, so it names exactly this order.
    const { data: order } = await supabase
      .from("orders")
      .select(
        "id, status, total_cents, payment_status, created_at, order_number",
      )
      .eq("booth_id", boothId)
      .eq("access_token", accessToken)
      .maybeSingle();
    // Cancelling leaves payment_status pending, so status is checked too.
    if (!order || order.status === "cancelled") return null;
    if (order.payment_status !== "pending") return null;

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;

    // order_ref is the idempotency key, so paykit's confirm screen finds this
    // same transaction by the order id.
    const paymentReference = await paymentReferenceForOrder(
      await createServiceClient(),
      boothId,
      user.id,
      { orderNumber: order.order_number, createdAt: order.created_at },
    );
    const checkout = await createCheckout({
      vendorId: user.id,
      amountCents: order.total_cents,
      orderRef: order.id,
      expiresAt: paymentDeadline(order.created_at),
      paymentReference: paymentReference ?? undefined,
    });
    return {
      orderId: order.id,
      amountCents: order.total_cents,
      transactionId: checkout.ok ? checkout.data.transactionId : null,
    };
  } catch (err) {
    console.error("placeWalkupOrder: payment lookup failed", err);
    return null;
  }
}

async function sendWalkupOrder(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  args: {
    p_booth_id: string;
    p_customer_name: string;
    p_items: PlaceOrderInput["items"];
    p_paid: boolean;
    p_discount_code?: string;
  },
  idempotencyKey?: string,
) {
  const keyed = await supabase.rpc("place_walkup_order", {
    ...args,
    p_idempotency_key: idempotencyKey,
  });
  // Migration 0153 is applied by hand after this code is live; until then
  // PostgREST knows no function that takes the key.
  if (keyed.error?.code !== "PGRST202") return keyed;
  return supabase.rpc("place_walkup_order", args);
}

// Map a place_walkup_order RAISE prefix to a vendor-facing message. Mirrors
// o/[code]/actions.ts#messageFor, minus the customer-only cases (ORDER_
// EXPIRED, ORDER_UNSERVABLE) that don't apply here — staff standing at the
// counter is the authority on whether they can take this order, not the
// booth's schedule/serviceability (see migration 0060's comment).
function messageFor(raw: string): string {
  const discount = discountErrorMessage(raw);
  if (discount) return discount;
  if (raw.includes("ORDER_UNAUTHORIZED")) return "Not your booth.";
  if (raw.includes("ORDER_SOLD_OUT") || raw.includes("ORDER_ITEM_UNAVAILABLE"))
    return "An item just sold out. Adjust the order.";
  if (raw.includes("ORDER_CAP_REACHED"))
    return "This booth has hit its item limit for today. Raise or clear the limit in booth settings to keep serving.";
  if (raw.includes("ORDER_RATE_LIMITED"))
    return "Too many orders too fast. Wait a moment and try again.";
  return "Could not place order. Please try again.";
}

/**
 * Staff-entered order from the dashboard live board, for a customer at the
 * counter (no QR/phone). Goes through place_walkup_order (migration 0061,
 * originally 0060) — a SECURITY DEFINER RPC that checks the caller owns
 * boothId, reprices every line from the stored menu (same trust boundary as
 * the customer path: a client-sent price is never trusted), and stamps
 * source='walkup'. Reuses placeOrderSchema: identical item shape to the
 * customer cart. `paid` places the order already settled; it's a no-op when
 * the booth doesn't take payment at all (place_walkup_order ignores it for a
 * not_required order). The dialog always passes false and collects payment
 * afterwards instead: an unpaid order comes back with `payment`, which is
 * what its payment step shows the customer.
 *
 * `idempotencyKey` is one per cart: a repeat of it returns the order already
 * placed (migration 0153), which must not print or notify a second time.
 */
export async function placeWalkupOrder(
  boothId: string,
  input: PlaceOrderInput,
  paid: boolean,
  idempotencyKey?: string,
): Promise<Result> {
  if (!uuidSchema.safeParse(boothId).success) return fail("Invalid booth");
  if (!z.boolean().safeParse(paid).success)
    return fail("Invalid payment state");
  if (!uuidSchema.optional().safeParse(idempotencyKey).success)
    return fail("Invalid order details");
  const code = input.discountCode?.trim();
  const parsed = placeOrderSchema.safeParse({
    ...input,
    discountCode: code ? code : undefined,
  });
  if (!parsed.success) return fail("Invalid order details");

  const supabase = await createServerClient();

  const args = {
    p_booth_id: boothId,
    p_customer_name: parsed.data.customerName,
    p_items: parsed.data.items,
    p_paid: paid,
    p_discount_code: parsed.data.discountCode,
  };
  const { data, error } = await sendWalkupOrder(supabase, args, idempotencyKey);
  if (error) {
    const message = messageFor(error.message);
    if (message === "Could not place order. Please try again.")
      console.error("placeWalkupOrder failed", error.message);
    return fail(message);
  }

  const out = z
    .object({
      order_number: z.string(),
      access_token: z.string(),
      replayed: z.boolean().optional(),
      status: z.string().optional(),
    })
    .safeParse(data);
  if (!out.success) {
    console.error("placeWalkupOrder: malformed RPC output");
    return fail("Could not place order. Please try again.");
  }

  const replayed = out.data.replayed === true;
  // Only a replay carries a status.
  const cancelled = out.data.status === "cancelled";

  if (paid && !replayed) await notifyPrintkit(boothId, out.data.order_number);

  return ok({
    orderNumber: out.data.order_number,
    accessToken: out.data.access_token,
    replayed,
    cancelled,
    payment:
      paid || cancelled
        ? null
        : await pendingPayment(supabase, boothId, out.data.access_token),
  });
}

type DiscountPreview = ActionResult<{
  code: string;
  discountCents: number;
  label: string | null;
}>;

/**
 * Prices a code for the walk-up summary. The booth is looked up through the
 * caller's own session (RLS), so a vendor can only preview codes against a
 * booth they own; place_walkup_order re-checks and redeems it.
 */
export async function checkWalkupDiscountCode(
  boothId: string,
  discountCode: string,
  subtotalCents: number,
  lines: unknown = [],
): Promise<DiscountPreview> {
  const input = discountCodeInputSchema.safeParse(discountCode);
  const parsedLines = previewLinesSchema.safeParse(lines);
  if (
    !uuidSchema.safeParse(boothId).success ||
    !input.success ||
    !parsedLines.success ||
    !z.number().int().nonnegative().max(10_000_000).safeParse(subtotalCents)
      .success
  )
    return fail("Code not valid");

  const supabase = await createServerClient();
  const { data: booth } = await supabase
    .from("booths")
    .select("short_code")
    .eq("id", boothId)
    .maybeSingle();
  if (!booth) return fail("Not your booth.");

  const service = await createServiceClient();
  const { data, error } = await service.rpc("preview_discount", {
    p_short_code: booth.short_code,
    p_code: input.data,
    p_subtotal_cents: subtotalCents,
    p_lines: parsedLines.data,
  });
  if (error) {
    return fail(
      discountErrorMessage(error.message) ?? "Could not check that code.",
    );
  }
  const out = z
    .object({
      code: z.string(),
      discount_cents: z.number().int(),
      label: z.string().nullish(),
    })
    .safeParse(data);
  if (!out.success) return fail("Could not check that code.");
  return ok({
    code: out.data.code,
    discountCents: out.data.discount_cents,
    label: out.data.label ?? null,
  });
}
