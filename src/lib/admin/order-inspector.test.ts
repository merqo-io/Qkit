import { describe, expect, it } from "vitest";
import {
  boothPaymentKind,
  buildOrderSearchPlan,
  buildTimeline,
  formatStamp,
  isUnsearchableQuery,
  maskCustomerName,
  maskEndpoint,
  ORDER_PAGE_SIZE,
  parseOrderSearch,
  printState,
  printkitHistoryUrl,
  summarizeAlerts,
  summarizeItems,
} from "./order-inspector";

const UUID = "123e4567-e89b-42d3-a456-426614174000";

describe("parseOrderSearch", () => {
  it("defaults to no filters on page 1", () => {
    expect(parseOrderSearch({})).toEqual({
      q: "",
      booth: "",
      from: undefined,
      to: undefined,
      page: 1,
    });
  });

  it("trims, takes the first repeated value and drops invalid input", () => {
    const p = parseOrderSearch({
      q: [" 42 ", "x"],
      from: "not-a-date",
      to: "2026-12-01",
      page: "-3",
    });
    expect(p.q).toBe("42");
    expect(p.from).toBeUndefined();
    expect(p.to).toBe("2026-12-01");
    expect(p.page).toBe(1);
  });
});

describe("buildOrderSearchPlan", () => {
  it("treats a uuid as an order id", () => {
    const plan = buildOrderSearchPlan(parseOrderSearch({ q: UUID }));
    expect(plan.idEq).toBe(UUID);
    expect(plan.orderNumbers).toEqual([]);
  });

  it("matches digits as both raw and zero-padded order numbers", () => {
    const plan = buildOrderSearchPlan(parseOrderSearch({ q: "42" }));
    expect(plan.orderNumbers).toEqual(["42", "0042"]);
  });

  it("reads the date range as Singapore days with an exclusive end", () => {
    const plan = buildOrderSearchPlan(
      parseOrderSearch({ from: "2026-12-01", to: "2026-12-02" }),
    );
    expect(plan.createdFrom).toBe("2026-11-30T16:00:00.000Z");
    expect(plan.createdBefore).toBe("2026-12-02T16:00:00.000Z");
  });

  it("splits booth into id or escaped name", () => {
    expect(
      buildOrderSearchPlan(parseOrderSearch({ booth: UUID })).boothId,
    ).toBe(UUID);
    const named = buildOrderSearchPlan(parseOrderSearch({ booth: "50%_off," }));
    expect(named.boothId).toBeNull();
    expect(named.boothNameLike).toBe("50\\%\\_off,");
  });

  it("computes the page range one row past the page size", () => {
    const plan = buildOrderSearchPlan(parseOrderSearch({ page: "3" }));
    expect(plan.rangeFrom).toBe(2 * ORDER_PAGE_SIZE);
    expect(plan.rangeTo).toBe(3 * ORDER_PAGE_SIZE);
  });

  it("flags free text as unsearchable", () => {
    expect(isUnsearchableQuery(parseOrderSearch({ q: "kopi" }))).toBe(true);
    expect(isUnsearchableQuery(parseOrderSearch({ q: "12" }))).toBe(false);
    expect(isUnsearchableQuery(parseOrderSearch({}))).toBe(false);
  });
});

describe("masking", () => {
  it("masks customer names to an initial", () => {
    expect(maskCustomerName("Alice Tan")).toBe("A***");
    expect(maskCustomerName("  ")).toBe("-");
  });

  it("keeps only the push endpoint host and last 4 characters", () => {
    const masked = maskEndpoint(
      "https://fcm.googleapis.com/fcm/send/abcdef1234",
    );
    expect(masked).toBe("fcm.googleapis.com/...1234");
    expect(masked).not.toContain("abcdef");
    expect(maskEndpoint("nonsense")).toBe("invalid endpoint");
  });
});

describe("buildTimeline", () => {
  it("orders oldest first, labels system actors and computes gaps", () => {
    const t = buildTimeline([
      {
        id: "2",
        from_status: "pending",
        to_status: "ready",
        actor: "auto_clear",
        created_at: "2026-12-01T00:05:00Z",
      },
      {
        id: "1",
        from_status: null,
        to_status: "pending",
        actor: UUID,
        created_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "3",
        from_status: "ready",
        to_status: "completed",
        actor: null,
        created_at: "2026-12-01T00:06:00Z",
      },
    ]);
    expect(t.map((e) => e.id)).toEqual(["1", "2", "3"]);
    expect(t[0]).toMatchObject({
      label: "created as pending",
      actorLabel: "vendor",
      isSystem: false,
      gapMs: null,
    });
    expect(t[1]).toMatchObject({
      actorLabel: "auto_clear",
      isSystem: true,
      gapMs: 300_000,
    });
    expect(t[2]).toMatchObject({ actorLabel: "system", isSystem: true });
  });

  it("returns an empty timeline for no events", () => {
    expect(buildTimeline([])).toEqual([]);
  });
});

describe("printState", () => {
  const now = Date.parse("2026-12-01T00:10:00Z");
  it("flags a label queued longer than 2 minutes", () => {
    expect(printState("queued", "2026-12-01T00:07:00Z", now).stuck).toBe(true);
  });
  it("does not flag a fresh queue, other statuses or missing timestamps", () => {
    expect(printState("queued", "2026-12-01T00:09:00Z", now).stuck).toBe(false);
    expect(printState("sent", "2026-12-01T00:00:00Z", now).stuck).toBe(false);
    expect(printState("queued", null, now).stuck).toBe(false);
  });
});

describe("summarizeItems", () => {
  it("flattens items with options and line totals", () => {
    expect(
      summarizeItems([
        {
          menuItemId: "m1",
          name: "Kopi",
          price_cents: 150,
          quantity: 2,
          options: [{ group: "Sugar", choice: "Less" }],
        },
      ]),
    ).toEqual([{ quantity: 2, name: "Kopi", options: "Less", lineCents: 300 }]);
  });

  it("returns no lines for malformed JSON", () => {
    expect(summarizeItems({ nope: true })).toEqual([]);
    expect(summarizeItems(null)).toEqual([]);
    expect(summarizeItems(["x"])).toEqual([]);
  });
});

describe("summarizeAlerts", () => {
  const base = {
    sent_at: "2026-12-01T00:00:00Z",
    delivered_at: null,
    first_tapped_at: null,
    tap_count: 0,
  };
  it("reports the furthest delivery state", () => {
    expect(summarizeAlerts(null, []).telegram.state).toBe("not_sent");
    expect(summarizeAlerts(base, []).telegram.state).toBe("sent");
    expect(
      summarizeAlerts({ ...base, delivered_at: "x" }, []).telegram.state,
    ).toBe("delivered");
    expect(
      summarizeAlerts({ ...base, delivered_at: "x", first_tapped_at: "y" }, [])
        .telegram.state,
    ).toBe("tapped");
  });

  it("never exposes a full push endpoint", () => {
    const a = summarizeAlerts(null, [
      {
        endpoint: "https://push.example.com/secret-token-9999",
        tag: "ready",
        created_at: "2026-12-01T00:00:00Z",
      },
    ]);
    expect(JSON.stringify(a)).not.toContain("secret-token");
  });
});

describe("boothPaymentKind and formatStamp", () => {
  it("reads the payment marker kind", () => {
    expect(boothPaymentKind({ kind: "paynow" })).toBe("paynow");
    expect(boothPaymentKind(null)).toBeNull();
    expect(boothPaymentKind([1])).toBeNull();
  });

  it("formats Singapore time and tolerates bad input", () => {
    expect(formatStamp("2026-12-01T00:00:00Z")).toContain("08:00:00");
    expect(formatStamp(null)).toBe("-");
    expect(formatStamp("garbage")).toBe("-");
  });
});

describe("printkitHistoryUrl", () => {
  it("points at the history page of the printkit base", () => {
    expect(printkitHistoryUrl("https://printkit.example.com")).toBe(
      "https://printkit.example.com/dashboard/history",
    );
    expect(printkitHistoryUrl("https://printkit.example.com/app/")).toBe(
      "https://printkit.example.com/dashboard/history",
    );
  });

  it("returns null when the base is missing or invalid", () => {
    expect(printkitHistoryUrl(undefined)).toBeNull();
    expect(printkitHistoryUrl("")).toBeNull();
    expect(printkitHistoryUrl("not a url")).toBeNull();
  });
});
