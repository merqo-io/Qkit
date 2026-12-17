import { describe, expect, it } from "vitest";
import {
  businessDayKey,
  comparison,
  daySummary,
  listDaysOut,
  moneyBreakdown,
  monthTotals,
  rush,
  whatSold,
  type InsightOrder,
} from "./day-summary";

let seq = 0;
function order(p: Partial<InsightOrder> & { at: string }): InsightOrder {
  const { at, ...rest } = p;
  seq += 1;
  return {
    id: `o${seq}`,
    status: "completed",
    total_cents: 1000,
    items: [],
    created_at: at,
    payment_status: "confirmed",
    payment_method_kind: "paynow",
    ...rest,
  };
}

const sgt = (d: string, hm: string) => `${d}T${hm}:00+08:00`;

describe("businessDayKey", () => {
  it("keeps 01:30 SGT with the previous day", () => {
    expect(businessDayKey(sgt("2026-07-12", "01:30"))).toBe("2026-07-11");
  });
  it("starts the new day at 04:00 SGT", () => {
    expect(businessDayKey(sgt("2026-07-12", "03:59"))).toBe("2026-07-11");
    expect(businessDayKey(sgt("2026-07-12", "04:00"))).toBe("2026-07-12");
  });
});

describe("daySummary and listDaysOut", () => {
  const orders = [
    order({ at: sgt("2026-07-11", "12:00"), total_cents: 500 }),
    order({ at: sgt("2026-07-12", "01:30"), total_cents: 700 }),
    order({ at: sgt("2026-07-11", "13:00"), status: "cancelled" }),
    order({ at: sgt("2026-07-11", "14:00"), payment_status: "pending" }),
    order({ at: sgt("2026-07-13", "10:00"), status: "cancelled" }),
    order({ at: sgt("2026-06-30", "10:00"), total_cents: 300 }),
  ];
  it("sums made money and excludes cancelled and unpaid", () => {
    expect(daySummary(orders, "2026-07-11")).toEqual({
      madeCents: 1200,
      orderCount: 3,
    });
  });
  it("lists days newest first and skips cancelled-only days", () => {
    expect(listDaysOut(orders).map((d) => d.day)).toEqual([
      "2026-07-11",
      "2026-06-30",
    ]);
  });
  it("totals a month", () => {
    const days = listDaysOut(orders);
    expect(monthTotals(days, "2026-07")).toEqual({
      madeCents: 1200,
      daysOut: 1,
    });
    expect(monthTotals(days, "2026-06")).toEqual({
      madeCents: 300,
      daysOut: 1,
    });
  });
});

describe("comparison", () => {
  const orders = [
    order({ at: sgt("2026-07-04", "12:00"), total_cents: 400 }),
    order({ at: sgt("2026-07-08", "12:00"), total_cents: 900 }),
    order({ at: sgt("2026-07-11", "12:00"), total_cents: 1000 }),
  ];
  it("last day out", () => {
    expect(comparison(orders, "2026-07-11", "last-day-out")).toEqual({
      otherDay: "2026-07-08",
      deltaCents: 100,
    });
  });
  it("same weekday", () => {
    expect(comparison(orders, "2026-07-11", "same-weekday")).toEqual({
      otherDay: "2026-07-04",
      deltaCents: 600,
    });
  });
  it("null when same weekday had no orders", () => {
    expect(comparison(orders, "2026-07-08", "same-weekday")).toBeNull();
  });
  it("null when there is no earlier day", () => {
    expect(comparison(orders, "2026-07-04", "last-day-out")).toBeNull();
  });
});

describe("moneyBreakdown", () => {
  const day = "2026-07-11";
  const orders = [
    order({ at: sgt(day, "10:00"), total_cents: 100 }),
    order({
      at: sgt(day, "10:05"),
      total_cents: 200,
      payment_method_kind: "pointer",
    }),
    order({
      at: sgt(day, "10:10"),
      total_cents: 300,
      payment_status: "not_required",
      payment_method_kind: null,
    }),
    order({
      at: sgt(day, "10:15"),
      total_cents: 400,
      payment_status: "claimed",
      order_number: "007",
    }),
    order({
      at: sgt(day, "10:20"),
      total_cents: 500,
      payment_status: "pending",
    }),
    order({ at: sgt(day, "10:25"), total_cents: 600, status: "cancelled" }),
  ];
  it("buckets each payment state and excludes cancelled elsewhere", () => {
    const m = moneyBreakdown(orders, day);
    expect(m.paidPayNow).toEqual({ count: 1, cents: 100 });
    expect(m.paidOther).toEqual({ count: 1, cents: 200 });
    expect(m.notPaidOnline).toEqual({ count: 1, cents: 300 });
    expect(m.pending).toEqual({ count: 1, cents: 500 });
    expect(m.cancelled).toEqual({ count: 1, cents: 0 });
    expect(m.toCheck.count).toBe(1);
    expect(m.toCheck.cents).toBe(400);
    expect(m.toCheck.orders[0]).toMatchObject({
      displayNumber: "007",
      totalCents: 400,
    });
  });
});

describe("whatSold", () => {
  const item = (name: string, quantity: number, choice?: string) => ({
    menuItemId: name,
    name,
    price_cents: 100,
    quantity,
    options: choice ? [{ group: "g", choice }] : undefined,
  });
  const days = [
    "2026-07-01",
    "2026-07-02",
    "2026-07-03",
    "2026-07-04",
    "2026-07-05",
  ];
  const orders = [
    order({ at: sgt("2026-06-30", "10:00"), items: [item("Tea", 100)] }),
    order({ at: sgt(days[0], "10:00"), items: [item("Tea", 4)] }),
    order({ at: sgt(days[1], "10:00"), items: [item("Tea", 0)] }),
    order({ at: sgt(days[2], "10:00"), items: [item("Tea", 2)] }),
    order({ at: sgt(days[3], "10:00"), items: [item("Tea", 2)] }),
    order({ at: sgt(days[3], "11:00"), items: [item("Tea", 0)] }),
    order({
      at: sgt("2026-07-06", "10:00"),
      items: [item("Tea", 3, "Less ice"), item("Cake", 5)],
    }),
    order({
      at: sgt("2026-07-06", "10:30"),
      items: [item("Tea", 3, "Less ice"), item("Tea", 1, "Hot")],
    }),
    order({
      at: sgt("2026-07-06", "11:00"),
      status: "cancelled",
      items: [item("Cake", 50)],
    }),
  ];
  it("sorts by quantity with options, cost and usual average over 4 prior days", () => {
    const { items, noSales } = whatSold(orders, "2026-07-06", [
      "Tea",
      "Cake",
      "Soup",
    ]);
    expect(items.map((i) => i.name)).toEqual(["Tea", "Cake"]);
    const tea = items[0];
    expect(tea.qty).toBe(7);
    expect(tea.cents).toBe(700);
    expect(tea.options).toEqual([
      { label: "Less ice", qty: 6 },
      { label: "Hot", qty: 1 },
    ]);
    expect(tea.usualQty).toBe(2);
    expect(tea.delta).toBe(5);
    expect(items[1].usualQty).toBe(0);
    expect(noSales).toEqual(["Soup"]);
  });
  it("has a null usual with no earlier day", () => {
    const { items } = whatSold(orders, "2026-06-30");
    expect(items[0].usualQty).toBeNull();
    expect(items[0].delta).toBeNull();
  });
});

describe("rush", () => {
  const day = "2026-07-11";
  const ready = (at: string, min: number) =>
    new Date(Date.parse(at) + min * 60_000).toISOString();
  const a = sgt(day, "12:05");
  const b = sgt(day, "12:30");
  const c = sgt(day, "14:10");
  const orders = [
    order({ at: a, ready_at: ready(a, 4) }),
    order({ at: b, ready_at: ready(b, 9) }),
    order({ at: c }),
    order({
      at: sgt(day, "12:40"),
      status: "cancelled",
      ready_at: ready(sgt(day, "12:40"), 60),
    }),
  ];
  it("fills the hour range and reports waits", () => {
    const r = rush(orders, day);
    expect(r.hours).toEqual([
      { hour: 12, orders: 2, longestWaitMin: 9 },
      { hour: 13, orders: 0, longestWaitMin: null },
      { hour: 14, orders: 1, longestWaitMin: null },
    ]);
    expect(r.busiestHour).toBe(12);
    expect(r.longestWaitMin).toBe(9);
  });
  it("orders after-midnight hours last", () => {
    const late = [
      order({ at: sgt(day, "23:10") }),
      order({ at: sgt("2026-07-12", "01:10") }),
    ];
    expect(rush(late, day).hours.map((h) => h.hour)).toEqual([23, 0, 1]);
  });
  it("is empty for a day with no orders", () => {
    expect(rush(orders, "2026-01-01")).toEqual({
      hours: [],
      busiestHour: null,
      longestWaitMin: null,
    });
  });
});
