import type { SupabaseClient } from "@supabase/supabase-js";
import { parseOrderItems } from "@/lib/schemas";
import type { StatsOrder } from "@/lib/stats";
import type { Database } from "@/lib/types";
import { readAllRows } from "@/lib/supabase/read-all";
import { REAL_ORDER_FILTER } from "@/lib/vendor-orders/real-orders";

async function readBoothBatches<T>(
  boothIds: string[],
  read: (ids: string[]) => Promise<T[]>,
): Promise<T[]> {
  const ids = [...new Set(boothIds)];
  const rows: T[] = [];
  for (let start = 0; start < ids.length; start += 100) {
    rows.push(...(await read(ids.slice(start, start + 100))));
  }
  return rows;
}

/** Fetch this vendor's orders for a window [gte, lt). RLS scopes to the vendor. */
export async function fetchOrders(
  supabase: SupabaseClient<Database>,
  boothIds: string[],
  gte: string,
  lt?: string,
): Promise<StatsOrder[]> {
  if (!boothIds.length) return [];
  const rows = await readBoothBatches(boothIds, (ids) =>
    readAllRows((from, to) => {
      let query = supabase
        .from("orders")
        .select(
          "status, total_cents, items, created_at, ready_at, payment_status, cancel_reason",
        )
        .in("booth_id", ids)
        .eq("is_test", false)
        .or(REAL_ORDER_FILTER)
        .gte("created_at", gte);
      if (lt) query = query.lt("created_at", lt);
      return query.order("id").range(from, to);
    }),
  );
  return rows.map((row) => ({
    status: row.status,
    total_cents: row.total_cents,
    items: parseOrderItems(row.items),
    created_at: row.created_at,
    ready_at: row.ready_at,
    payment_status: row.payment_status,
    cancel_reason: row.cancel_reason,
  }));
}
