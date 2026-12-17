import type { createServerClient } from "@/lib/supabase/server";
import {
  HISTORY_PAGE_SIZE,
  historyWindow,
  PAID_PAYMENT_STATUSES,
  type HistoryFilters,
} from "@/lib/vendor-orders/filters";

type ServerClient = Awaited<ReturnType<typeof createServerClient>>;

export const HISTORY_ORDER_COLUMNS =
  "id, booth_id, order_number, customer_name, items, status, total_cents, payment_status, payment_method_kind, print_status, source, created_at, completed_at" as const;

/**
 * Escapes LIKE wildcards so a vendor typing "50%" or "a_b" searches for those
 * characters instead of matching everything. PostgREST also treats `*` as an
 * ilike wildcard and has no escape for it, so it becomes the single-character
 * wildcard `_`, which still matches a literal asterisk.
 */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\*/g, "_");
}

// Commas and parentheses would end a PostgREST or() condition early, so the
// value is double-quoted with backslash and quote escaped.
function quoteOrValue(value: string): string {
  const escaped = value.replace(/[\\"]/g, (c) => "\\" + c);
  return '"' + escaped + '"';
}

export function searchOrFilter(q: string): string {
  const pattern = quoteOrValue(`%${escapeLike(q)}%`);
  return `customer_name.ilike.${pattern},order_number.ilike.${pattern}`;
}

export function historyRangeBounds(page: number): { from: number; to: number } {
  const from = (page - 1) * HISTORY_PAGE_SIZE;
  return { from, to: from + HISTORY_PAGE_SIZE - 1 };
}

/**
 * One page of the vendor's orders, newest first, with the exact match count.
 * `windowFloorIso` is the plan's history floor and is applied here, in the
 * query, so a hand-edited URL cannot reach past it.
 */
export function buildHistoryQuery(
  supabase: ServerClient,
  args: {
    boothIds: string[];
    filters: HistoryFilters;
    windowFloorIso: string | null;
    now?: Date;
  },
) {
  const { boothIds, filters, windowFloorIso, now } = args;
  const window = historyWindow(filters, now);
  const scopedBooths =
    filters.boothId && boothIds.includes(filters.boothId)
      ? [filters.boothId]
      : boothIds;

  let query = supabase
    .from("orders")
    .select(HISTORY_ORDER_COLUMNS, { count: "exact" })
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
  if (filters.source) query = query.eq("source", filters.source);
  if (filters.q) query = query.or(searchOrFilter(filters.q));

  const { from, to } = historyRangeBounds(filters.page);
  return query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);
}
