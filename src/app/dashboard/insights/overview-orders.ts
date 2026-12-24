import type { SupabaseClient } from "@supabase/supabase-js";
import type { InsightOrder } from "@/lib/insights/day-summary";
import { parseOrderItems } from "@/lib/schemas";
import { REAL_ORDER_FILTER } from "@/lib/vendor-orders/real-orders";
import type { Database } from "@/lib/types";

/** PostgREST silently truncates any select at max_rows (1000), so read in pages of that size. */
export const PAGE_SIZE = 1000;
/** A runaway read fails loudly rather than rendering understated totals. */
export const MAX_ROWS = 100_000;

const COLUMNS =
  "id, order_number, status, total_cents, items, created_at, ready_at, payment_status, payment_method_kind";

/** Pages fetched together after the first; most vendors fit in the first page alone. */
const PARALLEL_PAGES = 4;

type OrderRow = Awaited<ReturnType<typeof readPage>>[number];

async function readPage(
  supabase: SupabaseClient<Database>,
  boothIds: string[],
  sinceIso: string,
  from: number,
) {
  const { data, error } = await supabase
    .from("orders")
    .select(COLUMNS)
    .in("booth_id", boothIds)
    .eq("is_test", false)
    .or(REAL_ORDER_FILTER)
    .gte("created_at", sinceIso)
    .order("created_at")
    .order("id")
    .range(from, from + PAGE_SIZE - 1);
  if (error || !data) {
    throw new Error("Could not load complete insight orders");
  }
  return data;
}

export async function fetchInsightOrders(
  supabase: SupabaseClient<Database>,
  boothIds: string[],
  sinceIso: string,
): Promise<InsightOrder[]> {
  if (boothIds.length === 0) return [];
  const rows: OrderRow[] = [];
  const toOrders = () =>
    rows.map((r) => ({ ...r, items: parseOrderItems(r.items) }));
  const first = await readPage(supabase, boothIds, sinceIso, 0);
  rows.push(...first);
  if (first.length < PAGE_SIZE) return toOrders();

  while (rows.length < MAX_ROWS) {
    const starts = Array.from(
      { length: PARALLEL_PAGES },
      (_, i) => rows.length + i * PAGE_SIZE,
    );
    const pages = await Promise.all(
      starts.map((from) => readPage(supabase, boothIds, sinceIso, from)),
    );
    for (const page of pages) {
      rows.push(...page);
      if (page.length < PAGE_SIZE) return toOrders();
    }
  }
  throw new Error("Too many orders to summarise");
}

/** Whether any sale exists at all, to tell a quiet period from a new vendor. */
export async function hasAnyOrder(
  supabase: SupabaseClient<Database>,
  boothIds: string[],
): Promise<boolean> {
  if (boothIds.length === 0) return false;
  const { data, error } = await supabase
    .from("orders")
    .select("id")
    .in("booth_id", boothIds)
    .eq("is_test", false)
    .or(REAL_ORDER_FILTER)
    .limit(1);
  if (error || !data) {
    throw new Error("Could not check for earlier orders");
  }
  return data.length > 0;
}
