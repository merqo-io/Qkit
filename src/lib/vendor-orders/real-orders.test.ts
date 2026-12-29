import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeOrdersClient } from "@/test/fixtures/fake-orders-client";

const { db, plan } = vi.hoisted(() => ({
  plan: { statsRanges: ["24h", "7d"] },
  db: { booths: [] as object[], orders: [] as object[] },
}));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  requireEntitledVendor: async () => ({
    vendor: { id: "v1", board_settings: { daily_order_number_reset: false } },
    entitlement: plan,
  }),
  loadEntitlement: async () => ({ user: { id: "v1" }, vendor: { id: "v1" } }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () =>
    fakeOrdersClient(db as Record<string, Record<string, unknown>[]>),
}));

import { GET } from "@/app/dashboard/completed/statement/route";
import { loadStatement } from "@/app/dashboard/completed/statement-data";
import { fetchInsightOrders } from "@/app/dashboard/insights/overview-orders";
import { fetchOrders } from "@/app/dashboard/stats/queries";
import { ordersDrilldownHref } from "@/lib/vendor-orders/drilldown";
import {
  chipOverrides,
  historySearchParams,
  parseHistoryFilters,
} from "@/lib/vendor-orders/filters";
import {
  groupByBusinessDay,
  paginateDays,
} from "@/lib/vendor-orders/statement";

function order(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    booth_id: "b1",
    order_number: id,
    customer_name: "Ann",
    items: [{ menuItemId: "m", name: "Kopi", price_cents: 150, quantity: 2 }],
    status: "completed",
    total_cents: 300,
    discount_cents: 0,
    payment_status: "confirmed",
    payment_method_kind: "paynow",
    created_at: "2026-06-12T01:00:00Z",
    ready_at: null,
    cancel_reason: null,
    is_test: false,
    ...over,
  };
}

const REAL = [
  order("0001"),
  order("0002", { payment_status: "not_required", payment_method_kind: null }),
  order("claimed", {
    order_number: null,
    status: "pending",
    payment_status: "claimed",
  }),
];
const NOT_SALES = [
  order("test-order", { is_test: true }),
  order("abandoned", {
    order_number: null,
    status: "pending",
    payment_status: "pending",
  }),
  order("abandoned-cancelled", {
    order_number: null,
    status: "cancelled",
    payment_status: "pending",
  }),
];
const ALL_TIME = parseHistoryFilters({ range: "all" });
const REAL_IDS = ["0001", "0002", "claimed"];
const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

beforeEach(() => {
  db.booths = [{ id: "b1", name: "Coffee", vendor_id: "v1" }];
  db.orders = [...REAL, ...NOT_SALES];
  plan.statsRanges = ["24h", "7d"];
});

describe("only real orders are sales", () => {
  it("keeps test and abandoned orders out of History rows, counts and totals", async () => {
    const data = await loadStatement(ALL_TIME);
    expect(ids(data.rows)).toEqual(REAL_IDS);
    const days = groupByBusinessDay(data.rows);
    expect(paginateDays(days, 1, 25).total).toBe(3);
    expect(days[0].receivedCents).toBe(600);
    expect(days[0].pendingCents).toBe(300);
  });

  it("applies search on top of the same rule", async () => {
    const data = await loadStatement(
      parseHistoryFilters({ range: "all", q: "kopi", payment: "pending" }),
    );
    expect(data.rows).toEqual([]);
    const found = await loadStatement(
      parseHistoryFilters({ range: "all", q: "kopi" }),
    );
    expect(ids(found.rows)).toEqual(REAL_IDS);
  });

  it("does not offer older orders when the only older ones are not sales", async () => {
    db.orders = NOT_SALES.map((o) => ({
      ...o,
      created_at: "2020-01-01T00:00:00Z",
    }));
    plan.statsRanges = ["24h"];
    expect((await loadStatement(ALL_TIME)).olderHidden).toBe(false);
    db.orders = [order("0001", { created_at: "2020-01-01T00:00:00Z" })];
    expect((await loadStatement(ALL_TIME)).olderHidden).toBe(true);
  });

  it("leaves them out of the CSV and adds Booth and Discount at the end", async () => {
    db.orders = [order("0001", { discount_cents: 50 }), ...NOT_SALES];
    const response = await GET(new Request("http://x/statement?range=all"));
    const [header, ...lines] = (await response.text()).split("\n");
    expect(header.split(",").slice(-3)).toEqual([
      "Amount (SGD)",
      "Booth",
      "Discount (SGD)",
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0].endsWith(",3.00,Coffee,0.50")).toBe(true);
  });

  it("reads the same orders for the Overview and the sales summary", async () => {
    const overview = await fetchInsightOrders(client(), ["b1"], "2026-01-01");
    expect(ids(overview)).toEqual(REAL_IDS);
    const stats = await fetchOrders(client(), ["b1"], "2026-01-01");
    expect(stats).toHaveLength(3);
  });
});

describe("abandoned checkouts under the Cancelled filter", () => {
  const CANCELLED = parseHistoryFilters({ range: "all", status: "cancelled" });
  const paidThenCancelled = order("0003", { status: "cancelled" });
  const onScreen = (filters = CANCELLED) =>
    loadStatement(filters, { listAbandoned: true });

  beforeEach(() => {
    db.orders = [...REAL, ...NOT_SALES, paidThenCancelled];
  });

  it("lists the cancelled ones on screen and adds nothing to any total", async () => {
    const data = await onScreen();
    expect(ids(data.rows)).toEqual(["0003", "abandoned-cancelled"]);
    const days = groupByBusinessDay(data.rows);
    expect(paginateDays(days, 1, 25).total).toBe(2);
    expect(days.map((d) => [d.receivedCents, d.pendingCents])).toEqual([
      [0, 0],
    ]);
  });

  it("leaves every other view as it was", async () => {
    for (const status of ["active", "completed"]) {
      const data = await onScreen(
        parseHistoryFilters({ range: "all", status }),
      );
      expect(data.rows.map((r) => r.id)).not.toContain("abandoned-cancelled");
    }
    const all = await onScreen(ALL_TIME);
    expect(ids(all.rows)).toEqual(["0001", "0002", "0003", "claimed"]);
  });

  it("keeps them out of the CSV download", async () => {
    const response = await GET(
      new Request("http://x/statement?range=all&status=cancelled"),
    );
    const lines = (await response.text()).split("\n").slice(1);
    expect(lines).toHaveLength(1);
    expect(lines[0].startsWith("0003,")).toBe(true);
  });

  const drillDown = () => {
    const href = ordersDrilldownHref({
      sinceMs: Date.parse("2026-06-11T20:00:00Z"),
      untilMs: Date.parse("2026-06-12T20:00:00Z"),
      status: "cancelled",
      back: "overview",
    });
    const params = new URL(href, "http://x").searchParams;
    return parseHistoryFilters(Object.fromEntries(params));
  };

  it("matches the Overview's count on a drill-down from it", async () => {
    const data = await onScreen(drillDown());
    expect(ids(data.rows)).toEqual(["0003"]);
  });

  it("lists them once the drill-down window is replaced by a range", async () => {
    const widened = historySearchParams(drillDown(), {
      range: "all",
      fromDate: undefined,
      toDate: undefined,
      sinceIso: undefined,
      untilIso: undefined,
      ...chipOverrides("cancel"),
    });
    const filters = parseHistoryFilters(Object.fromEntries(widened));
    expect(filters.back).toBe("overview");
    const data = await onScreen(filters);
    expect(ids(data.rows)).toEqual(["0003", "abandoned-cancelled"]);
  });

  it("offers older orders only for rows the Cancelled list would show", async () => {
    plan.statsRanges = ["24h"];
    const old = (id: string) => ({
      ...NOT_SALES.find((o) => o.id === id)!,
      created_at: "2020-01-01T00:00:00Z",
    });
    db.orders = [old("abandoned-cancelled")];
    expect((await onScreen()).olderHidden).toBe(true);
    db.orders = [old("abandoned")];
    expect((await onScreen()).olderHidden).toBe(false);
  });
});

function client() {
  return fakeOrdersClient(
    db as Record<string, Record<string, unknown>[]>,
  ) as never;
}
