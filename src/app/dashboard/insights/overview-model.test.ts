import { describe, expect, it } from "vitest";
import type { InsightOrder } from "@/lib/insights/day-summary";
import {
  alignToBusinessDay,
  buildOverview,
  businessHourMs,
  dayBoundsMs,
  overviewHref,
  pickDay,
} from "./overview-model";

const BOOTH = "123e4567-e89b-42d3-a456-426614174000";

let n = 0;
function order(
  over: Partial<InsightOrder> & { created_at: string },
): InsightOrder {
  n += 1;
  return {
    id: `o${n}`,
    order_number: String(n),
    status: "completed",
    total_cents: 500,
    items: [{ name: "Kopi", quantity: 1, price_cents: 500 }],
    ready_at: null,
    payment_status: "confirmed",
    payment_method_kind: "paynow",
    ...over,
  } as InsightOrder;
}

const DAY = "2026-12-12";
const ORDERS: InsightOrder[] = [
  order({
    created_at: "2026-12-12T03:30:00Z",
    ready_at: "2026-12-12T03:45:00Z",
  }),
  order({
    created_at: "2026-12-12T04:00:00Z",
    payment_status: "claimed",
    total_cents: 700,
  }),
  order({
    created_at: "2026-12-12T05:00:00Z",
    payment_status: "not_required",
    payment_method_kind: null,
  }),
  order({ created_at: "2026-12-12T05:30:00Z", status: "cancelled" }),
  order({ created_at: "2026-12-05T03:30:00Z", total_cents: 400 }),
];

function params(href: string): URLSearchParams {
  return new URL(href, "http://x").searchParams;
}

describe("business day bounds", () => {
  it("runs 04:00 SGT to 04:00 SGT the next day", () => {
    const { sinceMs, untilMs } = dayBoundsMs(DAY);
    expect(new Date(sinceMs).toISOString()).toBe("2026-12-11T20:00:00.000Z");
    expect(new Date(untilMs).toISOString()).toBe("2026-12-12T20:00:00.000Z");
  });
  it("places hours before the cutoff on the next calendar date", () => {
    expect(new Date(businessHourMs(DAY, 23)).toISOString()).toBe(
      "2026-12-12T15:00:00.000Z",
    );
    expect(new Date(businessHourMs(DAY, 1)).toISOString()).toBe(
      "2026-12-12T17:00:00.000Z",
    );
  });
});

describe("pickDay", () => {
  it("keeps a requested day that has orders", () => {
    expect(pickDay("2026-12-05", ["2026-12-12", "2026-12-05"])).toBe(
      "2026-12-05",
    );
  });
  it("falls back to the latest day for junk or unknown days", () => {
    expect(pickDay("nope", ["2026-12-12"])).toBe("2026-12-12");
    expect(pickDay("2026-01-01", ["2026-12-12"])).toBe("2026-12-12");
    expect(pickDay(undefined, [])).toBeNull();
  });
});

describe("buildOverview", () => {
  const model = buildOverview({
    orders: ORDERS,
    day: DAY,
    menuItemNames: ["Kopi", "Ice kachang"],
    boothId: BOOTH,
  });

  it("totals the day and compares it with both bases", () => {
    expect(model.hero).toEqual({ madeCents: 1000, orderCount: 3 });
    expect(model.comparisons["last-day-out"]).toMatchObject({
      otherDay: "2026-12-05",
      deltaCents: 600,
    });
    expect(model.comparisons["same-weekday"]?.otherDay).toBe("2026-12-05");
  });

  it("links every money row to the exact business day with a back marker", () => {
    const { sinceMs, untilMs } = dayBoundsMs(DAY);
    const byKey = Object.fromEntries(model.money.map((r) => [r.key, r.href]));
    for (const href of Object.values(byKey)) {
      const p = params(href);
      expect(p.get("view")).toBe("orders");
      expect(p.get("since")).toBe(new Date(sinceMs).toISOString());
      expect(p.get("until")).toBe(new Date(untilMs).toISOString());
      expect(p.get("back")).toBe("overview");
      expect(p.get("booth")).toBe(BOOTH);
    }
    for (const key of ["paynow", "offline", "check"]) {
      expect(params(byKey[key]).get("status")).toBe("active");
    }
    expect(params(byKey.paynow).get("payment")).toBe("confirmed");
    expect(params(byKey.paynow).get("kind")).toBe("paynow");
    expect(params(byKey.offline).get("payment")).toBe("not_required");
    expect(params(byKey.check).get("payment")).toBe("claimed");
    expect(params(byKey.cancelled).get("status")).toBe("cancelled");
    expect(model.claimed).toMatchObject({ count: 1 });
  });

  it("counts cancelled orders and lists days grouped by month", () => {
    expect(model.money.find((r) => r.key === "cancelled")?.count).toBe(1);
    expect(model.months).toHaveLength(1);
    expect(model.months[0]).toMatchObject({
      label: "December",
      daysOut: 2,
      madeCents: 1400,
    });
    expect(model.months[0].days[0].href).toBe(
      `/dashboard/insights?view=overview&day=2026-12-12&booth=${BOOTH}`,
    );
    expect(model.dayLabel).toBe("Sat 12 Dec");
  });

  it("lists items sold and menu items that did not sell", () => {
    expect(model.sold.items[0]).toMatchObject({ name: "Kopi", qty: 3 });
    expect(model.sold.noSales).toEqual(["Ice kachang"]);
  });

  it("opens an hour from its exact bounds", () => {
    const hour = model.rush.hours[0];
    expect(hour).toMatchObject({ hour: 11, label: "11am", orders: 1 });
    const p = params(hour.href);
    const since = Date.parse(p.get("since") ?? "");
    expect(Date.parse(p.get("until") ?? "") - since).toBe(3_600_000);
    expect(p.get("back")).toBe("overview");
    expect(model.rush.sentence).toContain("Busiest");
  });

  it("builds the day link without a booth", () => {
    expect(overviewHref("2026-12-12")).toBe(
      "/dashboard/insights?view=overview&day=2026-12-12",
    );
  });
});

describe("paid-another-way rows", () => {
  const day = "2026-12-12";
  const model = buildOverview({
    orders: [
      order({
        created_at: "2026-12-12T04:00:00Z",
        payment_method_kind: "pointer",
      }),
      order({ created_at: "2026-12-12T04:10:00Z", payment_method_kind: null }),
      order({
        created_at: "2026-12-12T04:20:00Z",
        payment_method_kind: "pointer",
        status: "cancelled",
      }),
    ],
    day,
    menuItemNames: [],
  });
  const row = (key: string) => model.money.find((r) => r.key === key);

  it("counts exactly what each kind link filters on, leaving cancelled out", () => {
    expect(row("pointer")).toMatchObject({ count: 1, cents: 500 });
    expect(params(row("pointer")?.href ?? "").get("kind")).toBe("pointer");
    expect(row("unrecorded")).toMatchObject({ count: 1 });
    expect(params(row("unrecorded")?.href ?? "").get("kind")).toBe("none");
    expect(row("paynow")?.count).toBe(0);
  });
});

describe("alignToBusinessDay", () => {
  it("moves a mid-day instant to the next 04:00 SGT start", () => {
    const mid = Date.parse("2026-12-10T10:00:00+08:00");
    expect(new Date(alignToBusinessDay(mid)).toISOString()).toBe(
      "2026-12-10T20:00:00.000Z",
    );
  });
  it("keeps an instant that already starts a business day", () => {
    const start = Date.parse("2026-12-10T04:00:00+08:00");
    expect(alignToBusinessDay(start)).toBe(start);
  });
  it("treats the small hours as the previous business day", () => {
    const night = Date.parse("2026-12-10T01:00:00+08:00");
    expect(new Date(alignToBusinessDay(night)).toISOString()).toBe(
      "2026-12-09T20:00:00.000Z",
    );
  });
});

describe("a requested day that has no orders", () => {
  it("builds the date button and links from the day actually shown", () => {
    const days = ["2026-12-12", "2026-12-05"];
    const picked = pickDay("2026-11-01", days);
    const model = buildOverview({
      orders: ORDERS,
      day: picked ?? "",
      menuItemNames: [],
    });
    expect(model.day).toBe("2026-12-12");
    expect(model.dayLabel).toBe("Sat 12 Dec");
    expect(params(model.money[0].href).get("since")).toBe(
      new Date(dayBoundsMs("2026-12-12").sinceMs).toISOString(),
    );
  });
});
