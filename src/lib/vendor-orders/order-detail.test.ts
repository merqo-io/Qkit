import { describe, expect, it, vi } from "vitest";
import {
  ORDER_DETAIL_COLUMNS,
  buildTimeline,
  fetchOrderDetail,
  formatElapsed,
  formatMoney,
  hasPrintActivity,
  lineTotalCents,
  orderIdSchema,
  parseOrderItems,
  printkitHistoryUrl,
  sgtDateTime,
  withinHistoryWindow,
} from "./order-detail";

describe("orderIdSchema", () => {
  it("accepts uuids and rejects everything else", () => {
    expect(
      orderIdSchema.safeParse("00000000-0000-4000-8000-000000000000").success,
    ).toBe(true);
    expect(orderIdSchema.safeParse("nope").success).toBe(false);
    expect(orderIdSchema.safeParse("").success).toBe(false);
  });
});

describe("ORDER_DETAIL_COLUMNS", () => {
  it("never selects secrets", () => {
    expect(ORDER_DETAIL_COLUMNS).not.toContain("access_token");
    expect(ORDER_DETAIL_COLUMNS).not.toContain("idempotency_key");
  });
});

describe("parseOrderItems", () => {
  it("parses options and quantities and drops malformed lines", () => {
    const items = parseOrderItems([
      {
        menuItemId: "m1",
        name: "Latte",
        price_cents: 450,
        quantity: 2,
        options: [{ group: "Size", choice: "Large" }],
      },
      { nonsense: true },
      "x",
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].options).toEqual([{ group: "Size", choice: "Large" }]);
  });

  it("returns an empty list for non-arrays", () => {
    expect(parseOrderItems(null)).toEqual([]);
    expect(parseOrderItems({})).toEqual([]);
  });

  it("computes line totals only when a price was snapshotted", () => {
    expect(
      lineTotalCents({
        menuItemId: "a",
        name: "A",
        quantity: 3,
        price_cents: 200,
      }),
    ).toBe(600);
    expect(
      lineTotalCents({ menuItemId: "a", name: "A", quantity: 3 }),
    ).toBeUndefined();
  });
});

describe("buildTimeline", () => {
  const created = "2026-07-01T02:00:00.000Z";

  it("shows only the placed step when there are no events", () => {
    expect(buildTimeline(created, [])).toEqual([
      { key: "placed", status: "placed", at: created },
    ]);
  });

  it("sorts events and prepends placed when events start later", () => {
    const steps = buildTimeline(created, [
      {
        from_status: "confirmed",
        to_status: "ready",
        created_at: "2026-07-01T02:10:00.000Z",
      },
      {
        from_status: "pending",
        to_status: "confirmed",
        created_at: "2026-07-01T02:05:00.000Z",
      },
    ]);
    expect(steps.map((s) => s.status)).toEqual([
      "placed",
      "confirmed",
      "ready",
    ]);
  });

  it("does not duplicate the start when an event is at creation time", () => {
    const steps = buildTimeline(created, [
      { from_status: null, to_status: "pending", created_at: created },
    ]);
    expect(steps.map((s) => s.status)).toEqual(["pending"]);
  });
});

describe("formatting helpers", () => {
  it("formats SGT time with a fixed zone", () => {
    expect(sgtDateTime("2026-07-01T02:00:00.000Z")).toMatch(/10:00:00\s?am/i);
  });

  it("formats dollars", () => {
    expect(formatMoney(1250)).toBe("$12.50");
  });
});

describe("print helpers", () => {
  it("treats not_required as no activity", () => {
    expect(hasPrintActivity("not_required")).toBe(false);
    expect(hasPrintActivity("failed")).toBe(true);
  });

  it("builds the vendor history link and fails closed", () => {
    expect(printkitHistoryUrl("https://print.example.com")).toBe(
      "https://print.example.com/dashboard/history",
    );
    expect(printkitHistoryUrl(undefined)).toBeNull();
    expect(printkitHistoryUrl("")).toBeNull();
    expect(printkitHistoryUrl("not a url")).toBeNull();
  });
});

describe("withinHistoryWindow", () => {
  it("allows everything with no window and filters older orders otherwise", () => {
    expect(withinHistoryWindow("2020-01-01T00:00:00Z", null)).toBe(true);
    expect(
      withinHistoryWindow("2026-06-30T00:00:00Z", "2026-07-01T00:00:00Z"),
    ).toBe(false);
    expect(
      withinHistoryWindow("2026-07-01T00:00:00Z", "2026-07-01T00:00:00Z"),
    ).toBe(true);
  });
});

function fakeClient(opts: {
  order: unknown;
  orderError?: { message: string } | null;
  events?: unknown[];
  eventsError?: { message: string } | null;
}) {
  const from = vi.fn((table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () =>
        Promise.resolve({
          data: opts.events ?? [],
          error: opts.eventsError ?? null,
        }),
      maybeSingle: () =>
        Promise.resolve(
          table === "orders"
            ? { data: opts.order, error: opts.orderError ?? null }
            : { data: { name: "Coffee" }, error: null },
        ),
    };
    return chain;
  });
  return { from } as unknown as Parameters<typeof fetchOrderDetail>[0];
}

const baseOrder = {
  id: "o1",
  booth_id: "b1",
  created_at: "2026-07-01T02:00:00.000Z",
  items: [{ menuItemId: "m", name: "Tea", quantity: 1 }],
};

describe("fetchOrderDetail", () => {
  it("returns not_found when RLS hides the row", async () => {
    const res = await fetchOrderDetail(fakeClient({ order: null }), "o1", null);
    expect(res.kind).toBe("not_found");
  });

  it("returns not_found outside the history window", async () => {
    const res = await fetchOrderDetail(
      fakeClient({ order: baseOrder }),
      "o1",
      "2026-07-02T00:00:00.000Z",
    );
    expect(res.kind).toBe("not_found");
  });

  it("returns error on a read failure", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await fetchOrderDetail(
      fakeClient({ order: null, orderError: { message: "boom" } }),
      "o1",
      null,
    );
    expect(res.kind).toBe("error");
    spy.mockRestore();
  });

  it("assembles booth name, items and timeline", async () => {
    const res = await fetchOrderDetail(
      fakeClient({ order: baseOrder, events: [] }),
      "o1",
      null,
    );
    expect(res.kind).toBe("ok");
    if (res.kind !== "ok") return;
    expect(res.detail.boothName).toBe("Coffee");
    expect(res.detail.items).toHaveLength(1);
    expect(res.detail.timeline[0].status).toBe("placed");
  });

  it("flags a failed events read", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await fetchOrderDetail(
      fakeClient({ order: baseOrder, eventsError: { message: "boom" } }),
      "o1",
      null,
    );
    spy.mockRestore();
    expect(res.kind === "ok" && res.detail.eventsFailed).toBe(true);
  });
});

describe("formatElapsed", () => {
  const t = (s: string) => `2026-07-01T02:${s}.000Z`;
  it("formats seconds, minutes and hours compactly", () => {
    expect(formatElapsed(t("00:00"), t("00:45"))).toBe("45s");
    expect(formatElapsed(t("00:00"), t("04:20"))).toBe("4m 20s");
    expect(formatElapsed(t("00:00"), t("05:00"))).toBe("5m");
    expect(
      formatElapsed("2026-07-01T02:00:00.000Z", "2026-07-01T03:05:00.000Z"),
    ).toBe("1h 5m");
    expect(
      formatElapsed("2026-07-01T02:00:00.000Z", "2026-07-01T04:00:00.000Z"),
    ).toBe("2h");
  });
  it("returns null for a negative or invalid gap", () => {
    expect(formatElapsed(t("05:00"), t("00:00"))).toBeNull();
    expect(formatElapsed("nope", t("00:00"))).toBeNull();
  });
});
