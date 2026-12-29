"use server";

import { headers } from "next/headers";
// eslint-disable-next-line no-restricted-imports -- anonymous customer flow; the order token or booth id is the credential
import { createServiceClient } from "@/lib/supabase/server";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { parseOrderRef } from "@/lib/schemas";
import { recordOrderStatusEvent } from "@/lib/audit";
import { vendorFacingOrderNumber } from "@/lib/daily-order-number";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { nudgeStockkitSales } from "@/lib/stockkit-nudge";

/**
 * Self-checkout pickup kiosk action: flips a `ready` order straight to
 * `completed`. Authorized purely by the scanned token — same trust level as
 * every other customer order action, see ../pickup/README.md. Distinguishes
 * "not ready yet" from "already collected" (a double-scan) from a genuinely
 * invalid booth/order/token so the kiosk can show the right message. Refuses
 * outright when the booth's `pickup_scan_enabled` switch is off, so a
 * disabled booth cannot be collected through a still-valid token.
 */
export async function confirmCollection(
  boothId: string,
  orderNumber: string,
  token: string,
): Promise<ActionResult<{ status: "completed"; displayNumber: string }>> {
  const parsed = parseOrderRef(boothId, orderNumber, token);
  if (!parsed.ok)
    return fail(parsed.field === "booth" ? "Invalid booth" : "Invalid order");

  const supabase = await createServiceClient();

  const ip = clientIp(await headers());
  const allowed = await rateLimit(`collect:${boothId}:${ip}`, 20, 60);
  if (!allowed) return fail("Too many attempts. Wait a moment.");

  const { data: booth } = await supabase
    .from("booths")
    .select("pickup_scan_enabled, vendor_id")
    .eq("id", boothId)
    .maybeSingle();
  if (!booth?.pickup_scan_enabled)
    return fail("Self-checkout pickup is off for this booth.");

  const { data: order } = await supabase
    .from("orders")
    .select("id, status, created_at, is_test")
    .eq("booth_id", boothId)
    .eq("order_number", orderNumber)
    .eq("access_token", token)
    .maybeSingle();
  if (!order) return fail("Invalid order");
  if (order.status === "completed") return fail("Already collected.");
  if (order.status !== "ready") return fail("Not ready yet.");

  // A customer can acknowledge pickup, but only the vendor can confirm money.
  const { data: rows, error } = await supabase
    .from("orders")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("id", order.id)
    .eq("status", "ready")
    .select("id");
  if (error) {
    console.error("confirmCollection failed", error.message);
    return fail("Could not complete order. Try again.");
  }
  if (!rows || rows.length === 0)
    return fail("Order changed. Try scanning again.");

  await recordOrderStatusEvent({
    order_id: order.id,
    from_status: "ready",
    to_status: "completed",
    actor: null,
  });
  if (!order.is_test) nudgeStockkitSales(booth.vendor_id);

  // The number on the customer's ticket, which is not orderNumber when the
  // vendor resets numbering daily.
  const displayNumber = await vendorFacingOrderNumber(
    supabase,
    booth.vendor_id,
    boothId,
    { orderNumber, createdAt: order.created_at },
  );

  return ok({ status: "completed", displayNumber });
}
