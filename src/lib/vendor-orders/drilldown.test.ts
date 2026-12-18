import { describe, expect, it } from "vitest";
import { insightsTabHref, ordersDrilldownHref, sgtDateOf } from "./drilldown";
import { historyWindow, parseHistoryFilters } from "./filters";

const NOW = Date.parse("2026-03-10T02:00:00+08:00");
const DAY = 24 * 60 * 60 * 1000;

describe("sgtDateOf", () => {
  it("uses the SGT calendar day, not the UTC one", () => {
    expect(sgtDateOf(NOW)).toBe("2026-03-10");
    expect(sgtDateOf(Date.parse("2026-03-09T16:00:00Z"))).toBe("2026-03-10");
    expect(sgtDateOf(Date.parse("2026-03-09T15:59:59Z"))).toBe("2026-03-09");
  });
});

describe("ordersDrilldownHref", () => {
  it("opens the orders view from the window start with booth and status", () => {
    expect(
      ordersDrilldownHref({
        boothId: "b1",
        sinceMs: NOW - 7 * DAY,
        status: "completed",
      }),
    ).toBe(
      `/dashboard/insights?view=orders&booth=b1&from=2026-03-03&since=${encodeURIComponent(new Date(NOW - 7 * DAY).toISOString())}&status=completed`,
    );
  });
  it("adds the paid payment filter for revenue", () => {
    const href = ordersDrilldownHref({
      boothId: "all",
      sinceMs: NOW,
      status: "active",
      payment: "paid",
    });
    const params = new URL(href, "http://x").searchParams;
    expect(params.get("status")).toBe("active");
    expect(params.get("payment")).toBe("paid");
  });
  it("omits the all-booths marker and an absent status", () => {
    const params = new URL(
      ordersDrilldownHref({ boothId: "all", sinceMs: NOW }),
      "http://x",
    ).searchParams;
    expect([...params.keys()]).toEqual(["view", "from", "since"]);
  });
  it("adds an exact until bound, payment kind and the back marker after since", () => {
    const params = new URL(
      ordersDrilldownHref({
        sinceMs: NOW,
        untilMs: NOW + DAY,
        payment: "confirmed",
        kind: "paynow",
        back: "overview",
      }),
      "http://x",
    ).searchParams;
    expect([...params.keys()]).toEqual([
      "view",
      "from",
      "since",
      "until",
      "payment",
      "kind",
      "back",
    ]);
    expect(params.get("until")).toBe(new Date(NOW + DAY).toISOString());
    expect(params.get("kind")).toBe("paynow");
    expect(params.get("back")).toBe("overview");
  });
  it("carries kind none for orders with no payment method", () => {
    const params = new URL(
      ordersDrilldownHref({ sinceMs: NOW, kind: "none" }),
      "http://x",
    ).searchParams;
    expect(params.get("kind")).toBe("none");
    expect(params.has("until")).toBe(false);
    expect(params.has("back")).toBe(false);
  });
  it("parses back into filters whose lower bound is the exact instant", () => {
    const uuid = "123e4567-e89b-42d3-a456-426614174000";
    const sinceMs = NOW - DAY / 2;
    const href = ordersDrilldownHref({
      boothId: uuid,
      sinceMs,
      status: "active",
      payment: "paid",
    });
    const raw = Object.fromEntries(new URL(href, "http://x").searchParams);
    const filters = parseHistoryFilters(raw);
    expect(filters).toMatchObject({
      boothId: uuid,
      status: "active",
      payment: "paid",
    });
    expect(historyWindow(filters, new Date(NOW)).fromIso).toBe(
      new Date(sinceMs).toISOString(),
    );
  });
});

describe("insightsTabHref", () => {
  it("maps the overview range to a from date and keeps the booth", () => {
    expect(
      insightsTabHref("orders", "overview", { range: "30d", booth: "b1" }, NOW),
    ).toBe(
      `/dashboard/insights?view=orders&booth=b1&from=2026-02-08&since=${encodeURIComponent(new Date(NOW - 30 * DAY).toISOString())}`,
    );
  });
  it("treats 24h as yesterday and a missing range as 7 days", () => {
    expect(insightsTabHref("orders", "overview", { range: "24h" }, NOW)).toBe(
      `/dashboard/insights?view=orders&from=2026-03-09&since=${encodeURIComponent("2026-03-08T16:00:00.000Z")}`,
    );
    expect(insightsTabHref("orders", "overview", {}, NOW)).toBe(
      `/dashboard/insights?view=orders&from=2026-03-03&since=${encodeURIComponent(new Date(NOW - 7 * DAY).toISOString())}`,
    );
  });
  it("keeps only the booth on the active orders tab", () => {
    expect(
      insightsTabHref(
        "orders",
        "orders",
        { view: "orders", booth: "b1", status: "ready" },
        NOW,
      ),
    ).toBe("/dashboard/insights?view=orders&booth=b1");
  });
  it("carries a stats range and booth back to the overview", () => {
    expect(
      insightsTabHref("overview", "orders", { range: "90d", booth: "b1" }, NOW),
    ).toBe("/dashboard/insights?view=overview&booth=b1&range=90d");
  });
  it("maps the history presets to their stats ranges and drops all", () => {
    expect(insightsTabHref("overview", "orders", { range: "today" }, NOW)).toBe(
      "/dashboard/insights?view=overview&range=24h",
    );
    expect(insightsTabHref("overview", "orders", { range: "7d" }, NOW)).toBe(
      "/dashboard/insights?view=overview&range=7d",
    );
    expect(insightsTabHref("overview", "orders", { range: "all" }, NOW)).toBe(
      "/dashboard/insights?view=overview",
    );
  });
});
