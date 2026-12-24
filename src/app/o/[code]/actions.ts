"use server";
import { z } from "zod";
import { headers } from "next/headers";
// eslint-disable-next-line no-restricted-imports -- the preview RPC is service-role only so the code limits cannot be bypassed
import { createServiceClient } from "@/lib/supabase/server";
import {
  clientIp,
  rateLimit,
  rateLimitReached,
  rateLimitStrict,
} from "@/lib/rate-limit";
import { orderSessionId } from "@/lib/order-session";
import { serverOnlyRpc } from "@/lib/ordering-rpc";
import {
  placeOrderSchema,
  type PlaceOrderInput,
  uuidSchema,
} from "@/lib/schemas";
import { logEvent } from "@/app/actions/events";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import {
  discountCodeInputSchema,
  discountErrorMessage,
  previewLinesSchema,
} from "@/lib/discount";
import { notifyVendorTelegram } from "./notify";

type Result = ActionResult<{
  orderNumber: string | null;
  boothId: string;
  accessToken: string;
}>;

const codeSchema = z.string().min(1).max(64);

const GENERIC_FAILURE = "Could not place order. Please try again.";

// Map a place_order RAISE prefix to a customer-facing message.
function messageFor(raw: string): string {
  const discount = discountErrorMessage(raw);
  if (discount) return discount;
  if (raw.includes("ORDER_EXPIRED")) return "This code expired. Please rescan.";
  if (raw.includes("ORDER_UNSERVABLE"))
    return "This booth isn't taking orders right now.";
  if (raw.includes("ORDER_SOLD_OUT") || raw.includes("ORDER_ITEM_UNAVAILABLE"))
    return "Sorry, an item just sold out. Please adjust your order.";
  if (raw.includes("ORDER_CAP_REACHED"))
    return "This booth has served everything it had.";
  if (raw.includes("ORDER_TOO_LARGE"))
    return "That is more than this booth takes in one order. Remove a few items and try again.";
  if (raw.includes("ORDER_BELOW_MIN"))
    return "An item in your order is below its minimum quantity. Adjust your order and try again.";
  if (raw.includes("ORDER_BUSY"))
    return "This booth has a lot of orders waiting for payment. Try again in a minute.";
  if (raw.includes("ORDER_RATE_LIMITED"))
    return "Too many orders too fast. Wait a moment and try again.";
  return GENERIC_FAILURE;
}

// What a wrong code gets, so a locked caller cannot tell the two apart.
const WRONG_CODE = "Code not valid";
const CODE_WINDOW_SECONDS = 600;

// Wrong codes allowed per window: this browser, then its address (loose: an
// event shares one). Shared by the preview and the order so neither can be used
// to guess past the other.
function codeBuckets(code: string, ip: string, sid: string) {
  return [
    { key: `discount-try:${code}:${ip}:${sid}`, limit: 10 },
    { key: `discount-try:${code}:${ip}`, limit: 60 },
  ];
}

/** Asked before a code is evaluated, so a refused guess learns nothing. */
async function codeLocked(
  code: string,
  ip: string,
  sid: string,
): Promise<boolean> {
  for (const { key, limit } of codeBuckets(code, ip, sid)) {
    if (await rateLimitReached(key, limit, CODE_WINDOW_SECONDS)) return true;
  }
  return false;
}

/**
 * Counts only a guess that was answered as wrong: a customer with a good code
 * has it re-checked on every basket change and must not run out.
 */
async function countIfWrongCode(
  raw: string,
  code: string,
  ip: string,
  sid: string,
): Promise<void> {
  if (discountErrorMessage(raw) !== WRONG_CODE) return;
  for (const { key, limit } of codeBuckets(code, ip, sid)) {
    await rateLimit(key, limit, CODE_WINDOW_SECONDS);
  }
}

/**
 * Let go of the basket hold the order came from (qkit.cart_holds, migration
 * 0096): the order now counts against stock itself, and leaving the hold up
 * would count the same items twice for its remaining minutes. Best-effort
 * and never throws; an unreleased hold simply expires.
 */
async function releaseHold(boothId: string, session: string): Promise<void> {
  try {
    await serverOnlyRpc((client) =>
      client.rpc("hold_cart", {
        p_booth_id: boothId,
        p_session: session,
        p_items: [],
      }),
    );
  } catch {
    // The hold lapses by itself within five minutes.
  }
}

/** Counts a newly placed order and alerts the vendor; neither can fail it. */
async function announceOrder(
  boothId: string,
  orderNumber: string | null,
): Promise<void> {
  // Funnel: an order landed. Paired with booth_view (QR landing) to measure
  // scan→order conversion. logEvent is best-effort and never throws, so
  // awaiting it can't fail a placed order.
  await logEvent("order_placed", { boothId });
  if (orderNumber) await notifyVendorTelegram(boothId, orderNumber);
}

export async function placeOrder(
  code: string,
  input: PlaceOrderInput,
  idempotencyKey: string,
): Promise<Result> {
  if (!codeSchema.safeParse(code).success)
    return fail("This code expired. Please rescan.");
  if (!uuidSchema.safeParse(idempotencyKey).success)
    return fail("Invalid request");
  const parsed = placeOrderSchema.safeParse(input);
  if (!parsed.success) return fail("Invalid order details");

  // Per-session key keeps shared venue Wi-Fi apart; per-IP cap bounds cookie-dropping clients.
  const ip = clientIp(await headers());
  const sid = await orderSessionId();
  const allowed =
    (await rateLimitStrict(`order:${code}:${ip}:${sid}`, 8, 60)) &&
    (await rateLimitStrict(`order:${code}:${ip}`, 60, 60));
  if (!allowed)
    return fail("Too many orders too fast. Wait a moment and try again.");

  if (parsed.data.discountCode && (await codeLocked(code, ip, sid)))
    return fail(WRONG_CODE);

  // Blank ("" or whitespace-only, from a field left empty) is treated the same
  // as omitted — both skip the merqo.customers write. See placeOrderSchema's
  // customerPhone comment for why this normalization lives here, not in the
  // schema itself.
  const phone =
    parsed.data.customerPhone && parsed.data.customerPhone.length > 0
      ? parsed.data.customerPhone
      : undefined;

  const { data, error } = await serverOnlyRpc((client) =>
    client.rpc("place_order", {
      p_short_code: code,
      p_customer_name: parsed.data.customerName,
      p_items: parsed.data.items,
      p_idempotency_key: idempotencyKey,
      p_customer_phone: phone,
      p_discount_code: parsed.data.discountCode,
    }),
  );
  if (error) {
    await countIfWrongCode(error.message, code, ip, sid);
    const message = messageFor(error.message);
    // Log only unexpected failures (those that fall through to the generic
    // message). Known business raises — sold out, expired, unservable, rate
    // limited — are normal outcomes, not bugs, so they'd only be log noise.
    if (message === GENERIC_FAILURE)
      console.error("placeOrder failed", error.message);
    return fail(message);
  }
  const out = z
    .object({
      order_number: z.string().nullable(),
      booth_id: z.string(),
      access_token: z.string(),
      // Absent until 0154, which reads as a first placement.
      replayed: z.boolean().optional(),
    })
    .safeParse(data);
  if (!out.success) {
    // The RPC succeeded but returned an unexpected shape — a real bug worth a log.
    console.error("placeOrder: malformed RPC output");
    return fail("Could not place order. Please try again.");
  }
  await releaseHold(out.data.booth_id, sid);

  // A replayed order was already counted and announced by its first placement.
  if (!out.data.replayed)
    await announceOrder(out.data.booth_id, out.data.order_number);

  return ok({
    orderNumber: out.data.order_number,
    boothId: out.data.booth_id,
    accessToken: out.data.access_token,
  });
}

type DiscountPreview = ActionResult<{
  code: string;
  discountCents: number;
  label: string | null;
}>;

/** Prices a code for the order page's "Have a code?" field; place_order re-checks and redeems it. */
export async function checkDiscountCode(
  code: string,
  discountCode: string,
  subtotalCents: number,
  lines: unknown = [],
): Promise<DiscountPreview> {
  const input = discountCodeInputSchema.safeParse(discountCode);
  const parsedLines = previewLinesSchema.safeParse(lines);
  if (
    !codeSchema.safeParse(code).success ||
    !input.success ||
    !parsedLines.success ||
    !Number.isInteger(subtotalCents)
  )
    return fail("Code not valid");

  const ip = clientIp(await headers());
  // Concurrent guesses can overshoot the wrong-code buckets; this bounds them.
  if (!(await rateLimitStrict(`discount:${code}:${ip}`, 20, 60)))
    return fail("Too many tries. Wait a moment and try again.");
  const sid = await orderSessionId();
  if (await codeLocked(code, ip, sid)) return fail(WRONG_CODE);

  const supabase = await createServiceClient();

  const { data, error } = await supabase.rpc("preview_discount", {
    p_short_code: code,
    p_code: input.data,
    p_subtotal_cents: subtotalCents,
    p_lines: parsedLines.data,
  });
  if (error) {
    await countIfWrongCode(error.message, code, ip, sid);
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
