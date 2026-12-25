"use server";

import { z } from "zod";
import { ownBoothOrderNumber } from "@/lib/own-booth-numbering";
import { uuidSchema } from "@/lib/schemas";
import { loadEntitlement } from "@/lib/supabase/get-entitlement";
import { createServerClient } from "@/lib/supabase/server";

// One alert names at most a few orders.
const idsSchema = z.array(uuidSchema).min(1).max(3);

/**
 * The number each of these orders is called by (the daily one when the vendor
 * resets numbering), keyed by order id, for toasts shown away from the board.
 * An order that is not on one of the caller's own booths is left out.
 */
export async function resolveAlertNumbers(
  orderIds: string[],
): Promise<Record<string, string>> {
  const parsed = idsSchema.safeParse(orderIds);
  if (!parsed.success) return {};
  const { user, vendor } = await loadEntitlement();
  if (!user || !vendor) return {};

  const supabase = await createServerClient();
  const { data: orders, error } = await supabase
    .from("orders")
    .select("id, booth_id, order_number, created_at, booths!inner(vendor_id)")
    .eq("booths.vendor_id", vendor.id)
    .in("id", parsed.data);
  if (error) {
    console.error("alert order read failed", error.message);
    return {};
  }

  const found: Record<string, string> = {};
  for (const order of orders ?? []) {
    if (order.order_number === null) continue;
    found[order.id] = await ownBoothOrderNumber(vendor.id, order.booth_id, {
      orderNumber: order.order_number,
      createdAt: order.created_at,
    });
  }
  return found;
}
