// Server only: reads orders with the service-role client.
import { createServiceClient } from "@/lib/supabase/server";
import { parseOrderItems } from "@/lib/schemas";
import { REAL_ORDER_FILTER } from "@/lib/vendor-orders/real-orders";
import { withDeadline } from "@/lib/deadline";
import type { PopularSales } from "@/lib/popular-items";

// Long enough to cover a few events, short enough to follow a changed menu.
const WINDOW_DAYS = 30;
// Bounds the read at a busy booth; the newest orders are enough to rank three.
const ORDER_CAP = 200;

// Test orders and abandoned checkouts sold nothing, so neither is read.
async function readSales(boothId: string): Promise<PopularSales | null> {
  const supabase = await createServiceClient();
  const since = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60_000);
  const { data, error } = await supabase
    .from("orders")
    .select("items")
    .eq("booth_id", boothId)
    .neq("status", "cancelled")
    .eq("is_test", false)
    .or(REAL_ORDER_FILTER)
    .gte("created_at", since.toISOString())
    .order("created_at", { ascending: false })
    .limit(ORDER_CAP);
  if (error) {
    console.error("popular items read failed", error.message);
    return null;
  }
  const quantities = new Map<string, number>();
  for (const order of data) {
    for (const line of parseOrderItems(order.items)) {
      const sold = quantities.get(line.menuItemId) ?? 0;
      quantities.set(line.menuItemId, sold + line.quantity);
    }
  }
  return { orders: data.length, quantities };
}

/** The booth's recent sales, or null to show no Popular section. */
export function loadPopularSales(
  boothId: string,
): Promise<PopularSales | null> {
  return withDeadline(readSales(boothId), null, "popular items");
}
