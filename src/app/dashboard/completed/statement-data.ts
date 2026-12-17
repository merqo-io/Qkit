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

async function hasOlderOrders(boothIds: string[], beforeIso: string) {
  const supabase = await createServerClient();
  const { data } = await supabase
    .from("orders")
    .select("id")
    .in("booth_id", boothIds)
    .lt("created_at", beforeIso)
    .limit(1);
  return (data?.length ?? 0) > 0;
}

/**
 * The vendor's orders for a filter set, read through their own session so RLS
 * decides what is visible. Search runs here, after the read, because it
 * matches item names and the number the vendor sees, neither of which is a
 * column.
 */
export async function loadStatement(
  filters: HistoryFilters,
): Promise<StatementData> {
  const { vendor, entitlement } = await requireEntitledVendor();
  const windowFloorIso =
    entitlement.statsRanges.length > 1 ? null : sgtYesterdayStartIso();
  const supabase = await createServerClient();

  const { data: booths, error: boothErr } = await supabase
    .from("booths")
    .select("id, name")
    .eq("vendor_id", vendor.id)
    .order("created_at", { ascending: true });
  if (boothErr)
    console.error("order history booths read failed", boothErr.message);
  const boothList: StatementBooth[] = booths ?? [];
  const boothIds = boothList.map((b) => b.id);

  let rows: StatementRow[] = [];
  let truncated = false;
  let failed = Boolean(boothErr);
  let olderHidden = false;
  if (boothIds.length > 0 && !boothErr) {
    const read = await readStatementRows<StatementRow>(
      (offset) =>
        buildStatementQuery(
          supabase,
          { boothIds, filters, windowFloorIso },
          offset,
        ) as unknown as PromiseLike<{
          data: StatementRow[] | null;
          error: { message: string } | null;
        }>,
    );
    if (read.error) {
      console.error("order history read failed", read.error);
      failed = true;
    }
    truncated = read.truncated;
    rows = truncated ? dropPartialOldestDay(read.rows) : read.rows;
    olderHidden =
      windowFloorIso && !read.error
        ? await hasOlderOrders(boothIds, windowFloorIso)
        : false;
  }

  const dailyNumbers = vendor.board_settings.daily_order_number_reset;
  const { baselines, degraded } = dailyNumbers
    ? await numberingStateForOwnBooths(boothIds)
    : { baselines: {}, degraded: undefined };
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
