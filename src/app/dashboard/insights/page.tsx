import Link from "next/link";
import { PageHeader } from "@merqo/ui";
import { insightsTabHref } from "@/lib/vendor-orders/drilldown";
import type { RawSearchParams } from "@/lib/vendor-orders/filters";
import { OrderHistory } from "../completed/order-history";
import { StatsOverview } from "../stats/stats-overview";
import { parseInsightsView, type InsightsView } from "./redirect-target";

export const revalidate = 0;

const VIEWS: { view: InsightsView; label: string }[] = [
  { view: "overview", label: "Overview" },
  { view: "orders", label: "Orders" },
];

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function ViewTabs({
  active,
  params,
  nowMs,
}: {
  active: InsightsView;
  params: RawSearchParams;
  nowMs: number;
}) {
  return (
    <nav aria-label="Insights views" className="mb-5 flex gap-2">
      {VIEWS.map(({ view, label }) => (
        <Link
          key={view}
          href={insightsTabHref(view, active, params, nowMs)}
          aria-current={view === active ? "page" : undefined}
          className={`inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-medium ${
            view === active
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border hover:bg-muted"
          }`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

export default async function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const view = parseInsightsView(params.view);
  // eslint-disable-next-line react-hooks/purity -- the tab links map the stats window to dates, read once per request
  const nowMs = Date.now();

  return (
    <div>
      <PageHeader eyebrow="Performance" title="Insights" />
      <ViewTabs active={view} params={params} nowMs={nowMs} />
      {view === "orders" ? (
        <OrderHistory searchParams={params} />
      ) : (
        <StatsOverview
          range={first(params.range)}
          booth={first(params.booth)}
        />
      )}
    </div>
  );
}
