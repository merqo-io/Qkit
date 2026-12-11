import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { requireEntitledVendor } from "@/lib/supabase/get-entitlement";
import { sgtStartOfDayIso, sgtYesterdayStartIso } from "@/lib/tz";
import { numberingStateForOwnBooths } from "@/lib/own-booth-numbering";
import {
  parseHistoryFilters,
  historySearchParams,
  type HistoryFilters,
  type RawSearchParams,
} from "@/lib/vendor-orders/filters";
import { buildHistoryQuery } from "@/lib/vendor-orders/query";
import { Ticket } from "@/components/widgets/ticket";
import { NumbersDegradedBanner } from "../board-sections";
import { HistoryFilterForm } from "./history-filters";
import {
  HistoryPagination,
  HistoryTable,
  type HistoryOrderRow,
} from "./history-table";
import { PageHeader } from "@merqo/ui";

export const revalidate = 0;

const PAGE_OUT_OF_RANGE = "PGRST103";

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

function hasActiveFilters(f: HistoryFilters): boolean {
  return Boolean(
    f.boothId ||
    f.fromDate ||
    f.toDate ||
    f.status ||
    f.payment ||
    f.source ||
    f.q ||
    f.range !== "today",
  );
}

function OlderHiddenNote() {
  return (
    <p className="mt-2 text-sm text-muted-foreground">
      Older orders are kept and show on Pro.
    </p>
  );
}

type HistoryBoothRow = { id: string; name: string; print_enabled: boolean };

async function loadOrders(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  boothIds: string[],
  filters: HistoryFilters,
  windowFloorIso: string | null,
) {
  if (!boothIds.length) {
    return {
      orders: [] as HistoryOrderRow[],
      total: 0,
      failed: false,
      olderHidden: false,
    };
  }
  const { data, error, count } = await buildHistoryQuery(supabase, {
    boothIds,
    filters,
    windowFloorIso,
  });
  if (error?.code === PAGE_OUT_OF_RANGE) {
    const qs = historySearchParams(filters, { page: 1 }).toString();
    redirect(qs ? `/dashboard/completed?${qs}` : "/dashboard/completed");
  }
  if (error) console.error("order history read failed", error.message);
  const orders = (data ?? []) as HistoryOrderRow[];
  const olderHidden =
    windowFloorIso && !error
      ? await hasOlderOrders(boothIds, windowFloorIso)
      : false;
  return {
    orders,
    total: count ?? orders.length,
    failed: Boolean(error),
    olderHidden,
  };
}

function EmptyState({
  filtered,
  olderHidden,
}: {
  filtered: boolean;
  olderHidden: boolean;
}) {
  const planLimited = !filtered && olderHidden;
  let title = "No orders yet today";
  let hint =
    "Orders show up here as they come in. Widen the date range to look back.";
  if (filtered) {
    title = "No matching orders";
    hint = "Try a different order number, name, booth, status, or date range.";
  } else if (planLimited) {
    title = "No orders in your history window";
    hint = "Your plan shows today and yesterday.";
  }
  return (
    <Ticket shadow="none" dashed className="mt-4 py-16 text-center">
      <p className="font-display text-xl font-semibold">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
      {olderHidden && <OlderHiddenNote />}
    </Ticket>
  );
}

function LoadError() {
  return (
    <div
      role="alert"
      className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning"
    >
      Couldn&apos;t load your orders. Refresh to try again.
    </div>
  );
}

export default async function OrderHistoryPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const filters = parseHistoryFilters(await searchParams);
  const { vendor, entitlement } = await requireEntitledVendor();
  const windowFloorIso =
    entitlement.statsRanges.length > 1 ? null : sgtYesterdayStartIso();
  const supabase = await createServerClient();

  const { data: booths, error: boothErr } = await supabase
    .from("booths")
    .select("id, name, print_enabled")
    .eq("vendor_id", vendor.id)
    .order("created_at", { ascending: true });
  if (boothErr)
    console.error("order history booths read failed", boothErr.message);

  const boothList: HistoryBoothRow[] = booths ?? [];
  const boothIds = boothList.map((b) => b.id);
  const { orders, total, failed, olderHidden } = await loadOrders(
    supabase,
    boothIds,
    filters,
    windowFloorIso,
  );

  const { baselines, degraded: numbersDegraded } = vendor.board_settings
    .daily_order_number_reset
    ? await numberingStateForOwnBooths(boothIds)
    : { baselines: {}, degraded: undefined };

  let body;
  if (boothErr || failed) {
    body = <LoadError />;
  } else if (orders.length === 0) {
    body = (
      <EmptyState
        filtered={hasActiveFilters(filters)}
        olderHidden={olderHidden}
      />
    );
  } else {
    body = (
      <>
        {olderHidden && <OlderHiddenNote />}
        <HistoryTable
          orders={orders}
          booths={boothList}
          baselines={baselines}
          todayStartIso={sgtStartOfDayIso()}
        />
        <HistoryPagination filters={filters} total={total} />
      </>
    );
  }

  return (
    <div>
      <PageHeader eyebrow="All orders" title="Order history" />
      {numbersDegraded && <NumbersDegradedBanner />}
      <HistoryFilterForm
        filters={filters}
        booths={boothList}
        dailyNumbers={vendor.board_settings.daily_order_number_reset}
      />
      {body}
    </div>
  );
}
