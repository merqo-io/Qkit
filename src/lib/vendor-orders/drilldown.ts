import { isStatsRange, type StatsRange } from "@/lib/plan";
import { rangeStartMs } from "@/lib/stats";
import type {
  HistoryPaymentFilter,
  HistoryStatusFilter,
  RawSearchParams,
} from "./filters";

export type InsightsTabView = "overview" | "orders";
/** payment_method_kind filter for the order list; `none` means no kind recorded. */
export type DrilldownPaymentKind = "paynow" | "pointer" | "none";

const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DEFAULT_STATS_RANGE = "7d";

function statsRangeOf(range: string | undefined): StatsRange | undefined {
  if (isStatsRange(range)) return range;
  return range === "today" ? "24h" : undefined;
}

/** The clock, read outside render so a server page can pass it down as data. */
export function requestTimeMs(): number {
  return Date.now();
}

/** The SGT calendar date (YYYY-MM-DD) an instant falls on. */
export function sgtDateOf(ms: number): string {
  return new Date(ms + SGT_OFFSET_MS).toISOString().slice(0, 10);
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function boothParam(value: string | undefined): string | undefined {
  return value && value !== "all" ? value : undefined;
}

/**
 * Stats windows (24h, 7d, 30d, 90d) and history presets (today, 7d, 30d, all)
 * share the `range` key but mean different things, so a stats window is handed
 * to the order list as an exact `since` instant (the stats query's own cutoff)
 * plus a `from` date that only keeps the date picker in step.
 */
export function ordersDrilldownHref({
  boothId,
  sinceMs,
  untilMs,
  status,
  payment,
  kind,
  back,
}: {
  boothId?: string;
  sinceMs: number;
  /** Exclusive upper bound, so a business day or one hour can be opened exactly. */
  untilMs?: number;
  status?: HistoryStatusFilter;
  payment?: HistoryPaymentFilter;
  kind?: DrilldownPaymentKind;
  /** Makes the order list show a back button to the Overview it came from. */
  back?: "overview";
}): string {
  const params = new URLSearchParams({ view: "orders" });
  const booth = boothParam(boothId);
  if (booth) params.set("booth", booth);
  params.set("from", sgtDateOf(sinceMs));
  params.set("since", new Date(sinceMs).toISOString());
  if (untilMs !== undefined)
    params.set("until", new Date(untilMs).toISOString());
  if (status) params.set("status", status);
  if (payment) params.set("payment", payment);
  if (kind) params.set("kind", kind);
  if (back) params.set("back", back);
  return `/dashboard/insights?${params.toString()}`;
}

/**
 * Href for an Insights tab that keeps the booth and the date window the vendor
 * is looking at. Overview carries its stats range into Orders as a `from` date;
 * going back, only a range the stats view understands survives.
 */
export function insightsTabHref(
  target: InsightsTabView,
  active: InsightsTabView,
  params: RawSearchParams,
  nowMs: number,
): string {
  const qs = new URLSearchParams({ view: target });
  const booth = boothParam(first(params.booth));
  if (booth) qs.set("booth", booth);
  const range = first(params.range);

  if (target === "overview") {
    const statsRange = statsRangeOf(range);
    if (statsRange) qs.set("range", statsRange);
  } else if (active === "overview") {
    const sinceMs = rangeStartMs(
      statsRangeOf(range) ?? DEFAULT_STATS_RANGE,
      nowMs,
      0,
    );
    qs.set("from", sgtDateOf(sinceMs));
    qs.set("since", new Date(sinceMs).toISOString());
  }
  return `/dashboard/insights?${qs.toString()}`;
}
