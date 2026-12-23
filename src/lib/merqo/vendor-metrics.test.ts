import { describe, it, expect } from "vitest";
import { resolveEntitlement, type StoredEntitlement } from "@/lib/plan";
import {
  computeVendorMetrics,
  metricsWindow,
  type VMOrder,
} from "./vendor-metrics";

// Noon in Singapore, so both boundaries are well inside their days.
const NOW = Date.parse("2026-06-10T04:00:00.000Z");
const SGT_MIDNIGHT = "2026-06-09T16:00:00.000Z";
const WEEK_AGO = "2026-06-03T04:00:00.000Z";

const PRO: StoredEntitlement = {
  tier: "qkit",
  founder: false,
  statsWindow: "90d",
  eventPassStartsAt: null,
  eventPassEndsAt: null,
  validUntil: null,
};

function order(created_at: string, over: Partial<VMOrder> = {}): VMOrder {
  return {
    status: "completed",
    payment_status: "confirmed",
    total_cents: 500,
    created_at,
    ...over,
  };
}

const before = (iso: string) => new Date(Date.parse(iso) - 1).toISOString();

function values(orders: VMOrder[], stored: StoredEntitlement | null) {
  return Object.fromEntries(
    computeVendorMetrics(orders, resolveEntitlement(stored, NOW), NOW).map(
      (m) => [m.key, m.value],
    ),
  );
}

describe("computeVendorMetrics", () => {
  it("returns zeros for a vendor with no orders, headline first", () => {
    expect(computeVendorMetrics([], resolveEntitlement(PRO, NOW), NOW)).toEqual(
      [
        { key: "orders_7d", label: "Orders (7 days)", value: "0" },
        { key: "sales_7d", label: "Sales (7 days)", value: "S$0.00" },
        { key: "orders_today", label: "Orders today", value: "0" },
      ],
    );
  });

  it("includes the exact 7-day and Singapore-midnight instants only", () => {
    const orders = [
      order(WEEK_AGO),
      order(before(WEEK_AGO)),
      order(SGT_MIDNIGHT),
      order(before(SGT_MIDNIGHT)),
    ];
    expect(values(orders, PRO)).toEqual({
      orders_7d: "3",
      sales_7d: "S$15.00",
      orders_today: "1",
    });
  });

  it("drops cancelled orders and counts only settled money as sales", () => {
    const at = new Date(NOW).toISOString();
    const orders = [
      order(at),
      order(at, { payment_status: "not_required" }),
      order(at, { status: "pending", payment_status: "pending" }),
      order(at, { status: "cancelled" }),
    ];
    expect(values(orders, PRO)).toEqual({
      orders_7d: "3",
      sales_7d: "S$10.00",
      orders_today: "3",
    });
  });

  it("shows a free vendor today's orders and no 7-day figure", () => {
    expect(values([order(new Date(NOW).toISOString())], null)).toEqual({
      orders_today: "1",
    });
    expect(metricsWindow(resolveEntitlement(null, NOW), NOW).sinceMs).toBe(
      Date.parse(SGT_MIDNIGHT),
    );
  });

  it("starts a pass-only vendor's figures at the pass and says so", () => {
    const start = "2026-06-10T01:00:00.000Z";
    const plan = resolveEntitlement(
      {
        ...PRO,
        tier: "free",
        statsWindow: "24h",
        eventPassStartsAt: start,
        eventPassEndsAt: "2026-06-12T01:00:00.000Z",
      },
      NOW,
    );
    const metrics = computeVendorMetrics(
      [order(start), order(before(start))],
      plan,
      NOW,
    );
    expect(metrics.map((m) => m.value)).toEqual(["1", "S$5.00", "1"]);
    expect(metrics[0].hint).toBe("Counted from the start of your Event Pass");
    expect(metricsWindow(plan, NOW).sinceMs).toBe(Date.parse(start));
  });
});
