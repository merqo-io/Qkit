import type { SupabaseClient } from "@supabase/supabase-js";
import type { InsightOrder } from "@/lib/insights/day-summary";
import { parseOrderItems } from "@/lib/schemas";
import type { Database } from "@/lib/types";

/** PostgREST silently truncates any select at max_rows (1000), so read in pages of that size. */
export const PAGE_SIZE = 1000;
/** A runaway read fails loudly rather than rendering understated totals. */
export const MAX_ROWS = 100_000;

const COLUMNS =
  "id, order_number, status, total_cents, items, created_at, ready_at, payment_status, payment_method_kind";

export async function fetchInsightOrders(
  supabase: SupabaseClient<Database>,
  boothIds: string[],
  sinceIso: string,
): Promise<InsightOrder[]> {
  if (boothIds.length === 0) return [];
  const orders: InsightOrder[] = [];
  while (orders.length < MAX_ROWS) {
    const { data, error } = await supabase
      .from("orders")
      .select(COLUMNS)
      .in("booth_id", boothIds)
      .gte("created_at", sinceIso)
      .order("created_at")
      .order("id")
      .range(orders.length, orders.length + PAGE_SIZE - 1);
    if (error || !data) {
      throw new Error("Could not load complete insight orders");
    }
    orders.push(
      ...data.map((r) => ({ ...r, items: parseOrderItems(r.items) })),
    );
    if (data.length < PAGE_SIZE) return orders;
  }
  throw new Error("Too many orders to summarise");
}
