import type { createServerClient } from "@/lib/supabase/server";
import {
  historyWindow,
  PAID_PAYMENT_STATUSES,
  type HistoryFilters,
} from "@/lib/vendor-orders/filters";
import { REAL_ORDER_FILTER } from "@/lib/vendor-orders/real-orders";

type ServerClient = Awaited<ReturnType<typeof createServerClient>>;

type HistoryQueryArgs = {
  boothIds: string[];
  filters: HistoryFilters;
  windowFloorIso: string | null;
  now?: Date;
  /** Set by the on-screen list only, see `listsAbandonedOrders`. */
  includeAbandoned?: boolean;
};

// The plan's history floor is applied in the query, so a hand-edited URL
// cannot reach past it.
function filteredOrders<C extends string>(
  supabase: ServerClient,
  columns: C,
  args: HistoryQueryArgs,
) {
  const { boothIds, filters, windowFloorIso, now, includeAbandoned } = args;
  const window = historyWindow(filters, now);
  const scopedBooths =
    filters.boothId && boothIds.includes(filters.boothId)
      ? [filters.boothId]
      : boothIds;

  let query = supabase
    .from("orders")
    .select(columns)
    .in("booth_id", scopedBooths)
    .eq("is_test", false);
  if (!includeAbandoned) query = query.or(REAL_ORDER_FILTER);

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
  "id, booth_id, order_number, customer_name, items, status, total_cents, payment_status, payment_method_kind, created_at, pay_code, discount_cents" as const;

/** Rows the day totals and the CSV read: far past one page, but bounded. */
export const STATEMENT_ROW_LIMIT = 5000;

// PostgREST caps one response at its max_rows setting (1000 by default), so a
// larger range is silently cut short; the statement reads in chunks this size.
export const STATEMENT_CHUNK = 1000;

/**
 * One chunk of the orders matching the filters (search text excluded: it
 * matches item names and shown numbers, which only the app can compute),
 * newest first, starting at `offset`.
 */
export function buildStatementQuery(
  supabase: ServerClient,
  args: HistoryQueryArgs,
  offset = 0,
) {
  return filteredOrders(supabase, STATEMENT_COLUMNS, args)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + STATEMENT_CHUNK - 1);
}

type ChunkResult<T> = {
  data: T[] | null;
  error: { message: string } | null;
};

/**
 * Reads the first chunk alone (most days fit in it), then the rest at once,
 * so a big range costs two round trips instead of one per chunk. Chunks are
 * consumed in order and the read ends at the first short one. `truncated` is
 * true only when the limit stopped the read with more rows possibly waiting.
 */
export async function readStatementRows<T>(
  fetchChunk: (offset: number) => PromiseLike<ChunkResult<T>>,
  limit = STATEMENT_ROW_LIMIT,
  chunk = STATEMENT_CHUNK,
): Promise<{ rows: T[]; truncated: boolean; error: string | null }> {
  const first = await fetchChunk(0);
  if (first.error)
    return { rows: [], truncated: false, error: first.error.message };
  const rows: T[] = [...(first.data ?? [])];
  if (rows.length < chunk) return { rows, truncated: false, error: null };

  const offsets: number[] = [];
  for (let offset = chunk; offset < limit; offset += chunk)
    offsets.push(offset);
  const rest = await Promise.all(offsets.map((o) => fetchChunk(o)));
  for (const result of rest) {
    if (result.error) {
      return { rows, truncated: false, error: result.error.message };
    }
    const got = result.data ?? [];
    rows.push(...got);
    if (got.length < chunk) return { rows, truncated: false, error: null };
  }
  return { rows, truncated: true, error: null };
}
