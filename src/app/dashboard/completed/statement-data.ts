import { createServerClient } from "@/lib/supabase/server";
import { requireEntitledVendor } from "@/lib/supabase/get-entitlement";
import { numberingStateForOwnBooths } from "@/lib/own-booth-numbering";
import { sgtStartOfDayIso, sgtYesterdayStartIso } from "@/lib/tz";
import type { NumberingBaselines } from "@/lib/numbering-baselines";
import { shownOrderNumber } from "@/lib/vendor-orders/display";
import type { HistoryFilters } from "@/lib/vendor-orders/filters";
import {
  buildStatementQuery,
  readStatementRows,
} from "@/lib/vendor-orders/query";
import {
  listsAbandonedOrders,
  REAL_ORDER_FILTER,
} from "@/lib/vendor-orders/real-orders";
import {
  dropPartialOldestDay,
  matchesStatementSearch,
  type StatementRow,
} from "@/lib/vendor-orders/statement";

export type StatementBooth = { id: string; name: string };

export type StatementData = {
  booths: StatementBooth[];
  rows: StatementRow[];
  baselines: Record<string, NumberingBaselines>;
  numbersDegraded: true | undefined;
  dailyNumbers: boolean;
  olderHidden: boolean;
  /** The read hit the row cap, so older matching orders are not listed. */
  truncated: boolean;
  failed: boolean;
  numberOf: (row: StatementRow) => string | null;
};

async function hasOlderOrders(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  boothIds: string[],
  beforeIso: string,
  includeAbandoned: boolean | undefined,
) {
  const base = supabase
    .from("orders")
    .select("id")
    .in("booth_id", boothIds)
    .eq("is_test", false);
  const listed = includeAbandoned
    ? base.eq("status", "cancelled")
    : base.or(REAL_ORDER_FILTER);
  const { data } = await listed.lt("created_at", beforeIso).limit(1);
  return (data?.length ?? 0) > 0;
}

/**
 * The vendor's orders for a filter set, read through their own session so RLS
 * decides what is visible. Search runs here, after the read, because it
 * matches item names and the number the vendor sees, neither of which is a
 * column. `listAbandoned` is for the on-screen list; the CSV leaves it off so
 * the download holds only orders that count.
 */
export async function loadStatement(
  filters: HistoryFilters,
  { listAbandoned }: { listAbandoned?: boolean } = {},
): Promise<StatementData> {
  const [{ vendor, entitlement }, supabase] = await Promise.all([
    requireEntitledVendor(),
    createServerClient(),
  ]);
  const windowFloorIso =
    entitlement.statsRanges.length > 1 ? null : sgtYesterdayStartIso();
  const dailyNumbers = vendor.board_settings.daily_order_number_reset;

  const { data: booths, error: boothErr } = await supabase
    .from("booths")
    .select("id, name")
    .eq("vendor_id", vendor.id)
    .order("created_at", { ascending: true });
  if (boothErr)
    console.error("order history booths read failed", boothErr.message);
  const boothList: StatementBooth[] = booths ?? [];
  const boothIds = boothList.map((b) => b.id);

  const noRead = {
    rows: [] as StatementRow[],
    truncated: false,
    error: null as string | null,
  };
  const canRead = boothIds.length > 0 && !boothErr;
  const includeAbandoned = listAbandoned && listsAbandonedOrders(filters);
  // The three reads depend only on the booth ids, so they overlap instead of queueing.
  const [read, older, numbering] = await Promise.all([
    canRead
      ? readStatementRows<StatementRow>(
          (offset) =>
            buildStatementQuery(
              supabase,
              { boothIds, filters, windowFloorIso, includeAbandoned },
              offset,
            ) as unknown as PromiseLike<{
              data: StatementRow[] | null;
              error: { message: string } | null;
            }>,
        )
      : Promise.resolve(noRead),
    canRead && windowFloorIso
      ? hasOlderOrders(supabase, boothIds, windowFloorIso, includeAbandoned)
      : Promise.resolve(false),
    dailyNumbers
      ? numberingStateForOwnBooths(boothIds)
      : Promise.resolve({ baselines: {}, degraded: undefined }),
  ]);

  let failed = Boolean(boothErr);
  if (read.error) {
    console.error("order history read failed", read.error);
    failed = true;
  }
  const truncated = read.truncated;
  let rows = truncated ? dropPartialOldestDay(read.rows) : read.rows;
  const olderHidden = !read.error && older;
  const { baselines, degraded } = numbering;
  const todayStartIso = sgtStartOfDayIso();
  const numberOf = (row: StatementRow) =>
    shownOrderNumber(row, baselines, todayStartIso);

  if (filters.q) {
    const q = filters.q;
    rows = rows.filter((r) => matchesStatementSearch(r, q, numberOf(r)));
  }

  return {
    booths: boothList,
    rows,
    baselines,
    numbersDegraded: degraded,
    dailyNumbers,
    olderHidden,
    truncated,
    failed,
    numberOf,
  };
}
