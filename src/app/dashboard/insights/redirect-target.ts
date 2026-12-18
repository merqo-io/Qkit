import type { RawSearchParams } from "@/lib/vendor-orders/filters";

export type InsightsView = "overview" | "orders";

export function parseInsightsView(
  raw: string | string[] | undefined,
): InsightsView {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === "orders" ? "orders" : "overview";
}

/** Insights URL for a retired route's query string, keeping every param and pinning the view. */
export function insightsHref(
  view: InsightsView,
  params: RawSearchParams = {},
): string {
  const qs = new URLSearchParams();
  qs.set("view", view);
  for (const [key, value] of Object.entries(params)) {
    if (key === "view" || value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) qs.append(key, v);
  }
  return `/dashboard/insights?${qs.toString()}`;
}
