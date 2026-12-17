import { BackButton } from "@merqo/ui";
import { Ticket } from "@/components/widgets/ticket";
import {
  HISTORY_PAGE_SIZE,
  overviewBackHref,
  parseHistoryFilters,
  type HistoryFilters,
  type RawSearchParams,
} from "@/lib/vendor-orders/filters";
import { STATEMENT_ROW_LIMIT } from "@/lib/vendor-orders/query";
import {
  groupByBusinessDay,
  paginateDays,
} from "@/lib/vendor-orders/statement";
import { NumbersDegradedBanner } from "../board-sections";
import { PendingContent } from "../insights/nav-pending";
import { HistoryControls } from "./history-controls";
import { HistoryList, HistoryPagination } from "./history-table";
import { loadStatement } from "./statement-data";

export const revalidate = 0;

function hasActiveFilters(f: HistoryFilters): boolean {
  return Boolean(
    f.boothId ||
    f.fromDate ||
    f.toDate ||
    f.sinceIso ||
    f.untilIso ||
    f.kind ||
    f.status ||
    f.payment ||
    f.source ||
    f.q ||
    f.range !== "today",
  );
}

function OlderHiddenNote() {
  return (
    <p className="mt-4 text-sm text-muted-foreground">
      Older orders are kept and show on Pro.
    </p>
  );
}

function TruncatedNote({ className }: { className: string }) {
  return (
    <p className={className}>
      Only the newest {STATEMENT_ROW_LIMIT} orders were read, so older ones are
      not listed or searched. Narrow the date range to reach them.
    </p>
  );
}

function EmptyState({
  filtered,
  olderHidden,
  truncated,
}: {
  filtered: boolean;
  olderHidden: boolean;
  truncated: boolean;
}) {
  const planLimited = !filtered && olderHidden;
  let title = "No orders yet today";
  let hint =
    "Orders show up here as they come in. Widen the date range to look back.";
  if (filtered) {
    title = "No matching orders";
    hint = "Try a different order number, item, amount, or date range.";
  } else if (planLimited) {
    title = "No orders in your history window";
    hint = "Your plan shows today and yesterday.";
  }
  return (
    <Ticket shadow="none" dashed className="mt-4 py-16 text-center">
      <p className="font-display text-xl font-semibold">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
      {olderHidden && <OlderHiddenNote />}
      {truncated && (
        <TruncatedNote className="mt-2 text-sm text-muted-foreground" />
      )}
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

export async function OrderHistory({
  searchParams,
}: {
  searchParams: RawSearchParams;
}) {
  const filters = parseHistoryFilters(searchParams);
  const data = await loadStatement(filters);
  const grouped = groupByBusinessDay(data.rows);
  const lastPage = Math.max(1, Math.ceil(data.rows.length / HISTORY_PAGE_SIZE));
  const page = Math.min(filters.page, lastPage);
  const { days, total } = paginateDays(grouped, page, HISTORY_PAGE_SIZE);

  let body;
  if (data.failed) {
    body = <LoadError />;
  } else if (total === 0) {
    body = (
      <EmptyState
        filtered={hasActiveFilters(filters)}
        olderHidden={data.olderHidden}
        truncated={data.truncated}
      />
    );
  } else {
    body = (
      <>
        {data.truncated && (
          <TruncatedNote className="mb-3 text-sm text-muted-foreground" />
        )}
        <HistoryList
          days={days}
          booths={data.booths}
          numberOf={data.numberOf}
        />
        <HistoryPagination filters={{ ...filters, page }} total={total} />
        {data.olderHidden && <OlderHiddenNote />}
      </>
    );
  }

  return (
    <div>
      {data.numbersDegraded && <NumbersDegradedBanner />}
      {filters.back === "overview" && (
        <div className="mb-3">
          <BackButton href={overviewBackHref(filters)} label="Overview" />
        </div>
      )}
      <HistoryControls filters={filters} booths={data.booths} />
      <PendingContent scope="filter">{body}</PendingContent>
    </div>
  );
}
