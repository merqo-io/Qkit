import { Suspense } from "react";
import { PageHeader, PageContainer } from "@merqo/ui";
import { insightsTabHref, requestTimeMs } from "@/lib/vendor-orders/drilldown";
import type { RawSearchParams } from "@/lib/vendor-orders/filters";
import { OrderHistory } from "../completed/order-history";
import { HistorySkeleton, OverviewSkeleton } from "./insights-skeletons";
import { NavPendingProvider, PendingContent } from "./nav-pending";
import { OverviewData } from "./overview-data";
import { parseInsightsView } from "./redirect-target";
import { ViewSwitch } from "./view-switch";

export const revalidate = 0;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const view = parseInsightsView(params.view);
  const nowMs = requestTimeMs();

  return (
    <PageContainer width="full">
      <NavPendingProvider>
        <PageHeader
          title="Insights"
          actions={
            <ViewSwitch
              active={view}
              hrefs={{
                overview: insightsTabHref("overview", view, params, nowMs),
                orders: insightsTabHref("orders", view, params, nowMs),
              }}
            />
          }
        />
        <PendingContent scope="view">
          <Suspense
            key={view}
            fallback={
              view === "orders" ? <HistorySkeleton /> : <OverviewSkeleton />
            }
          >
            {view === "orders" ? (
              <OrderHistory searchParams={params} />
            ) : (
              <OverviewData
                day={first(params.day)}
                booth={first(params.booth)}
                nowMs={nowMs}
              />
            )}
          </Suspense>
        </PendingContent>
      </NavPendingProvider>
    </PageContainer>
  );
}
