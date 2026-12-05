"use server";

// eslint-disable-next-line no-restricted-imports -- anonymous customer flow; the order token is the credential
import { createServiceClient } from "@/lib/supabase/server";
import { emailConfigured, sendEmail } from "@/lib/email/resend";
import {
  buildOrderReceiptEmail,
  type ReceiptInput,
  type ReceiptPayment,
} from "@/lib/email/order-receipt";
import { headers } from "next/headers";
import { resolveOrderDisplay } from "@/lib/order-display";
import { clientIp, rateLimitStrict } from "@/lib/rate-limit";
import { requestOrigin } from "@/lib/request-origin";
import {
  parseOrderItems,
  parseOrderRef,
  receiptEmailSchema,
} from "@/lib/schemas";
import { formatOptions, orderHasPricing } from "@/lib/utils";

export type EmailReceiptResult =
  | { ok: true }
  | {
      ok: false;
      error: "invalid_email" | "not_found" | "unavailable" | "rate_limited";
    };

function receiptPayment(value: string): ReceiptPayment {
  return value === "pending" || value === "claimed" || value === "confirmed"
    ? value
    : "not_required";
}

type ReceiptOrder = {
  customer_name: string | null;
  items: unknown;
  total_cents: number;
  discount_label: string | null;
  discount_cents: number;
  payment_status: string;
  payment_method_kind: "pointer" | "paynow" | null;
  paid_at: string | null;
  created_at: string;
};

async function displayNumber(
  supabase: Awaited<ReturnType<typeof createServiceClient>>,
  boothId: string,
  vendorId: string,
  order: { order_number: string | null; created_at: string },
): Promise<string | null> {
  if (!order.order_number) return null;
  return resolveOrderDisplay(supabase, boothId, vendorId, {
    orderNumber: order.order_number,
    createdAt: order.created_at,
  });
}

function orderLink(
  origin: string | null,
  ref: { boothId: string; orderNumber: string; token: string },
): string | null {
  return origin
    ? `${origin}/order/${ref.boothId}/${ref.orderNumber}?t=${ref.token}`
    : null;
}

function receiptInput(
  order: ReceiptOrder,
  extra: { boothName: string; orderNumber: string | null; link: string | null },
): ReceiptInput {
  const items = parseOrderItems(order.items);
  return {
    ...extra,
    placedAt: order.created_at,
    customerName: order.customer_name || null,
    // The status page shows price_cents x quantity per line and "Free" for a
    // line without a price; the receipt matches it so the two never disagree.
    lines: items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      options: formatOptions(item.options),
      amountCents: (item.price_cents ?? 0) * item.quantity,
    })),
    priced: orderHasPricing(items),
    discountLabel: order.discount_label,
    discountCents: order.discount_cents,
    totalCents: order.total_cents,
    paymentStatus: receiptPayment(order.payment_status),
    paymentMethodKind: order.payment_method_kind,
    paidAt: order.paid_at,
  };
}

/**
 * Emails the customer a receipt for this order, once, now. The access token
 * authorizes it and the address is used for the send and nothing else: it is
 * not stored and not logged. Every status but cancelled qualifies; an order
 * still awaiting payment does not (its page redirects to /pay). Never throws:
 * the status page treats every failure as a message, not a crash.
 */
export async function emailReceipt(input: {
  boothId: string;
  orderNumber: string;
  token: string;
  email: string;
}): Promise<EmailReceiptResult> {
  const ref = parseOrderRef(input.boothId, input.orderNumber, input.token);
  if (!ref.ok) return { ok: false, error: "not_found" };
  const email = receiptEmailSchema.safeParse(
    typeof input.email === "string" ? input.email.trim() : input.email,
  );
  if (!email.success) return { ok: false, error: "invalid_email" };

  try {
    if (!emailConfigured()) return { ok: false, error: "unavailable" };
    const ip = clientIp(await headers());
    if (!(await rateLimitStrict(`receipt-email:${ip}`, 5, 60))) {
      return { ok: false, error: "rate_limited" };
    }

    const supabase = await createServiceClient();
    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select(
        "order_number, customer_name, items, status, total_cents, discount_label, discount_cents, payment_status, payment_method_kind, paid_at, created_at",
      )
      .eq("booth_id", input.boothId)
      .eq("order_number", input.orderNumber)
      .eq("access_token", input.token)
      .maybeSingle();
    if (orderError) {
      console.error("emailReceipt lookup failed", orderError.message);
      return { ok: false, error: "unavailable" };
    }
    if (
      !order ||
      order.status === "cancelled" ||
      order.payment_status === "pending"
    ) {
      return { ok: false, error: "not_found" };
    }

    // Charged only after the token matched, so a stranger guessing order
    // numbers cannot burn the real customer's budget.
    const orderAllowed = await rateLimitStrict(
      `receipt-email-order:${input.boothId}:${input.orderNumber}`,
      5,
      600,
    );
    if (!orderAllowed) return { ok: false, error: "rate_limited" };

    const { data: booth } = await supabase
      .from("booths")
      .select("name, vendor_id")
      .eq("id", input.boothId)
      .maybeSingle();
    if (!booth) return { ok: false, error: "not_found" };

    const orderNumber = await displayNumber(
      supabase,
      input.boothId,
      booth.vendor_id,
      order,
    );
    const content = buildOrderReceiptEmail(
      receiptInput(order, {
        boothName: booth.name,
        orderNumber,
        link: orderLink(await requestOrigin(), input),
      }),
    );
    const sent = await sendEmail({ to: email.data, ...content });
    return sent ? { ok: true } : { ok: false, error: "unavailable" };
  } catch (err) {
    console.error(
      "emailReceipt failed",
      err instanceof Error ? err.name : "unknown",
    );
    return { ok: false, error: "unavailable" };
  }
}
