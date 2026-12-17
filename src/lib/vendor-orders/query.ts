import type { createServerClient } from "@/lib/supabase/server";
import {
  historyWindow,
  PAID_PAYMENT_STATUSES,
  type HistoryFilters,
} from "@/lib/vendor-orders/filters";

type ServerClient = Awaited<ReturnType<typeof createServerClient>>;

type HistoryQueryArgs = {
  boothIds: string[];
  filters: HistoryFilters;
  windowFloorIso: string | null;
  now?: Date;
};

// The plan's history floor is applied in the query, so a hand-edited URL
// cannot reach past it.
function filteredOrders<C extends string>(
  supabase: ServerClient,
  columns: C,
  args: HistoryQueryArgs,
) {
  const { boothIds, filters, windowFloorIso, now } = args;
  const window = historyWindow(filters, now);
  const scopedBooths =
    filters.boothId && boothIds.includes(filters.boothId)
      ? [filters.boothId]
      : boothIds;

  let query = supabase
    .from("orders")
    .select(columns)
    .in("booth_id", scopedBooths);

  const floor = [window.fromIso, windowFloorIso]
    .filter((v): v is string => v !== null)
    .sort()
    .at(-1);
  if (floor) query = query.gte("created_at", floor);
  if (window.toExclusiveIso)
    query = query.lt("created_at", window.toExclusiveIso);
  if (filters.status === "active") query = query.neq("status", "cancelled");
  else if (filters.status) query = query.eq("status", filters.status);
  if (filters.payment === "paid")
    query = query.in("payment_status", PAID_PAYMENT_STATUSES);
  else if (filters.payment) query = query.eq("payment_status", filters.payment);
  if (filters.kind === "none") query = query.is("payment_method_kind", null);
  else if (filters.kind) query = query.eq("payment_method_kind", filters.kind);
  if (filters.source) query = query.eq("source", filters.source);
  return query;
}

export const STATEMENT_COLUMNS =
  "id, booth_id, order_number, customer_name, items, status, total_cents, payment_status, payment_method_kind, created_at" as const;

/** Rows the day totals and the CSV read: far past one page, but bounded. */
export const STATEMENT_ROW_LIMIT = 5000;

/**
 * Every order matching the filters (search text excluded: it matches item
 * names and shown numbers, which only the app can compute), newest first, so
 * day headers total the whole day and the CSV covers the full filter set.
 */
export function buildStatementQuery(
  supabase: ServerClient,
  args: HistoryQueryArgs,
) {
  return filteredOrders(supabase, STATEMENT_COLUMNS, args)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(0, STATEMENT_ROW_LIMIT - 1);
}
