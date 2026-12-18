import { describe, expect, it } from "vitest";
import type { StatsRange } from "@/lib/plan";
import type { OrderStatus, PaymentKind, PaymentStatus } from "@/lib/types";
import { computeStats, rangeStartMs, type StatsOrder } from "@/lib/stats";
import { ordersDrilldownHref } from "./drilldown";
import {
  historyWindow,
  matchesHistoryFilters,
  parseHistoryFilters,
} from "./filters";

const NOW = Date.parse("2026-03-10T15:30:00+08:00");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const RANGES: StatsRange[] = ["24h", "7d", "30d", "90d"];
const STATUSES: OrderStatus[] = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "completed",
  "cancelled",
];
const PAYMENTS: PaymentStatus[] = [
  "not_required",
  "pending",
  "claimed",
  "confirmed",
];

type Row = StatsOrder & {
  payment_status: PaymentStatus;
  payment_method_kind?: PaymentKind | null;
};

function buildOrders(): Row[] {
  const offsets: number[] = [];
  for (const range of RANGES) {
    const start = rangeStartMs(range, NOW, 0);
    offsets.push(
      start - NOW - 1,
      start - NOW,
      start - NOW + 1,
      start - NOW - DAY,
      start - NOW + DAY,
    );
  }
  offsets.push(-HOUR, -2 * HOUR);
  const rows: Row[] = [];
  let n = 0;
  for (const offset of offsets) {
    for (const status of STATUSES) {
      const payment = PAYMENTS[n++ % PAYMENTS.length];
      rows.push({
        status,
        total_cents: 100 + n,
        items: [],
        created_at: new Date(NOW + offset).toISOString(),
        payment_status: payment,
      });
    }
  }
  return rows;
}

function linkedCount(
  rows: Row[],
  href: string,
): { count: number; cents: number } {
  const raw = Object.fromEntries(new URL(href, "http://x").searchParams);
  const filters = parseHistoryFilters(raw);
  const window = historyWindow(filters, new Date(NOW));
  const matched = rows.filter((o) => matchesHistoryFilters(o, filters, window));
  return {
    count: matched.length,
    cents: matched.reduce((sum, o) => sum + o.total_cents, 0),
  };
}

describe("stats tiles and their drill-down lists agree", () => {
  const all = buildOrders();

  it.each(RANGES)("Orders, Revenue and Fulfilled match for %s", (range) => {
    const sinceMs = rangeStartMs(range, NOW, 0);
    const inWindow = all.filter((o) => Date.parse(o.created_at) >= sinceMs);
    const summary = computeStats(inWindow);
    expect(inWindow.length).toBeGreaterThan(0);
    expect(inWindow.length).toBeLessThan(all.length);

    const orders = linkedCount(
      all,
      ordersDrilldownHref({ sinceMs, status: "active" }),
    );
    expect(orders.count).toBe(summary.orderCount);

    const revenue = linkedCount(
      all,
      ordersDrilldownHref({ sinceMs, status: "active", payment: "paid" }),
    );
    expect(revenue.cents).toBe(summary.revenue_cents);

    const completed = linkedCount(
      all,
      ordersDrilldownHref({ sinceMs, status: "completed" }),
    );
    expect(completed.count).toBe(summary.completed);
  });

  it("applies a plan floor the same way on both sides", () => {
    const floorMs = NOW - 3 * DAY;
    const sinceMs = rangeStartMs("30d", NOW, floorMs);
    const summary = computeStats(
      all.filter((o) => Date.parse(o.created_at) >= sinceMs),
    );
    const orders = linkedCount(
      all,
      ordersDrilldownHref({ sinceMs, status: "active" }),
    );
    expect(orders.count).toBe(summary.orderCount);
  });
});

describe("since, until and kind in a hand-built href", () => {
  const since = new Date(NOW - 2 * HOUR).toISOString();
  const until = new Date(NOW - HOUR).toISOString();
  const at = (offset: number, kind: PaymentKind | null): Row => ({
    status: "completed",
    total_cents: 500,
    items: [],
    created_at: new Date(NOW + offset).toISOString(),
    payment_status: "confirmed",
    payment_method_kind: kind,
  });
  const rows = [
    at(-3 * HOUR, "paynow"),
    at(-2 * HOUR, "paynow"),
    at(-2 * HOUR + 1, null),
    at(-HOUR - 1, "paynow"),
    at(-HOUR, "paynow"),
    at(-HOUR / 2, "paynow"),
  ];

  it("keeps the lower bound inclusive and the upper bound exclusive", () => {
    const href = `/dashboard/insights?view=orders&since=${since}&until=${until}`;
    expect(linkedCount(rows, href).count).toBe(3);
  });

  it("narrows to a payment kind", () => {
    const base = `/dashboard/insights?view=orders&since=${since}&until=${until}`;
    expect(linkedCount(rows, `${base}&kind=paynow`).count).toBe(2);
    expect(linkedCount(rows, `${base}&kind=none`).count).toBe(1);
  });
});
