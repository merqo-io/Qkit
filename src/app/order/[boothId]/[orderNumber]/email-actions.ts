"use server";

// eslint-disable-next-line no-restricted-imports -- order_ready_emails is service-role only (migration 0131); the order token is the credential
import { createServiceClient } from "@/lib/supabase/server";
import { emailConfigured } from "@/lib/email/resend";
import { headers } from "next/headers";
import { clientIp, rateLimitStrict } from "@/lib/rate-limit";
import { requestOrigin } from "@/lib/request-origin";
import { parseOrderRef, readyEmailSchema } from "@/lib/schemas";

export type SubscribeReadyEmailResult =
  | { ok: true }
  | { ok: false; error: "invalid_email" | "not_found" | "unavailable" };

/**
 * Saves the address for the one-off "your order is ready" email, replacing any
 * earlier address on the same order. The access token authorizes it, and only
 * an unfinished order qualifies so a finished one cannot collect an address
 * that would never be used. Never throws: the status page treats every
 * failure as a message, not a crash.
 */
export async function subscribeReadyEmail(input: {
  boothId: string;
  orderNumber: string;
  token: string;
  email: string;
}): Promise<SubscribeReadyEmailResult> {
  const ref = parseOrderRef(input.boothId, input.orderNumber, input.token);
  if (!ref.ok) return { ok: false, error: "not_found" };
  const email = readyEmailSchema.safeParse(
    typeof input.email === "string" ? input.email.trim() : input.email,
  );
  if (!email.success) return { ok: false, error: "invalid_email" };

  try {
    if (!emailConfigured()) return { ok: false, error: "unavailable" };
    const ip = clientIp(await headers());
    const allowed =
      (await rateLimitStrict(`ready-email:${ip}`, 10, 60)) &&
      (await rateLimitStrict(
        `ready-email-order:${input.boothId}:${input.orderNumber}`,
        20,
        600,
      ));
    if (!allowed) return { ok: false, error: "unavailable" };

    const supabase = await createServiceClient();
    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id")
      .eq("booth_id", input.boothId)
      .eq("order_number", input.orderNumber)
      .eq("access_token", input.token)
      .in("status", ["pending", "confirmed", "preparing"])
      .maybeSingle();
    if (orderError) {
      console.error("subscribeReadyEmail lookup failed", orderError.message);
      return { ok: false, error: "unavailable" };
    }
    if (!order) return { ok: false, error: "not_found" };

    const origin = await requestOrigin();
    const linkUrl = origin
      ? `${origin}/order/${input.boothId}/${input.orderNumber}?t=${input.token}`
      : null;
    const { error } = await supabase
      .from("order_ready_emails")
      .upsert(
        { order_id: order.id, email: email.data, link_url: linkUrl },
        { onConflict: "order_id" },
      );
    if (error) {
      console.error("subscribeReadyEmail failed", error.message);
      return { ok: false, error: "unavailable" };
    }
    return { ok: true };
  } catch (err) {
    console.error(
      "subscribeReadyEmail failed",
      err instanceof Error ? err.message : err,
    );
    return { ok: false, error: "unavailable" };
  }
}
