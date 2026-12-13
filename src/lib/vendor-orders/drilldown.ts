import { isStatsRange } from "@/lib/plan";
import { rangeStartMs } from "@/lib/stats";
import type { OrderStatus } from "@/lib/types";
import type { RawSearchParams } from "./filters";

export type InsightsTabView = "overview" | "orders";

const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DEFAULT_STATS_RANGE = "7d";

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
 * to the order list as an explicit `from` date. History filters whole SGT days,
 * so the first day is included in full even when the stats window starts
 * mid-day.
 */
export function ordersDrilldownHref({
  boothId,
  sinceMs,
  status,
}: {
  boothId?: string;
  sinceMs: number;
  status?: OrderStatus;
}): string {
  const params = new URLSearchParams({ view: "orders" });
  const booth = boothParam(boothId);
  if (booth) params.set("booth", booth);
  params.set("from", sgtDateOf(sinceMs));
  if (status) params.set("status", status);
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
    if (isStatsRange(range)) qs.set("range", range);
  } else if (active === "overview") {
    const statsRange = isStatsRange(range) ? range : DEFAULT_STATS_RANGE;
    qs.set("from", sgtDateOf(rangeStartMs(statsRange, nowMs, 0)));
  }
  return `/dashboard/insights?${qs.toString()}`;
}
