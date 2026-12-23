import { formatMoney } from "@merqo/ui";
import type { Entitlement } from "@/lib/plan";
import { isRevenueOrder, rangeStartMs } from "@/lib/stats";
import { sgtStartOfDayIso } from "@/lib/tz";
import type { OrderStatus, PaymentStatus } from "@/lib/types";

export type VendorMetric = {
  key: string;
  label: string;
  value: string;
  hint?: string;
};

export type VMOrder = {
  status: OrderStatus;
  payment_status: PaymentStatus | null;
  total_cents: number;
  created_at: string;
};

type MetricsPlan = Pick<Entitlement, "statsRanges" | "statsSince">;

/**
 * The window bounds behind each figure, clamped to the plan the same way qkit's
 * own stats are. `weekStartMs` is null when the plan does not show 7 days.
 */
export function metricsWindow(plan: MetricsPlan, nowMs: number) {
  const floorMs = plan.statsSince ? Date.parse(plan.statsSince) : 0;
  const todayStartMs = Math.max(
    Date.parse(sgtStartOfDayIso(new Date(nowMs))),
    floorMs,
  );
  const weekStartMs = plan.statsRanges.includes("7d")
    ? rangeStartMs("7d", nowMs, floorMs)
    : null;
  return {
    weekStartMs,
    todayStartMs,
    /* The oldest instant the query has to reach. */
    sinceMs: weekStartMs ?? todayStartMs,
  };
}

/**
 * Pure aggregation behind GET /api/merqo/vendor-metrics. `orders` are this
 * vendor's non-test orders. Orders and sales follow `computeStats`: cancelled
 * orders never count, and only settled money is a sale.
 */
export function computeVendorMetrics(
  orders: VMOrder[],
  plan: MetricsPlan,
  nowMs: number,
): VendorMetric[] {
  const { weekStartMs, todayStartMs } = metricsWindow(plan, nowMs);
  const live = orders.filter((o) => o.status !== "cancelled");
  const since = (startMs: number) =>
    live.filter((o) => Date.parse(o.created_at) >= startMs);
  // A pass-only vendor's figures start at the pass, which the label alone hides.
  const hint = plan.statsSince
    ? { hint: "Counted from the start of your Event Pass" }
    : {};

  const today: VendorMetric = {
    key: "orders_today",
    label: "Orders today",
    value: String(since(todayStartMs).length),
    ...hint,
  };
  if (weekStartMs === null) return [today];

  const week = since(weekStartMs);
  const salesCents = week
    .filter(isRevenueOrder)
    .reduce((sum, o) => sum + o.total_cents, 0);
  return [
    {
      key: "orders_7d",
      label: "Orders (7 days)",
      value: String(week.length),
      ...hint,
    },
    {
      key: "sales_7d",
      label: "Sales (7 days)",
      value: formatMoney(salesCents),
      ...hint,
    },
    today,
  ];
}
