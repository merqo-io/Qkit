import { describe, expect, it } from "vitest";
import {
  historySearchParams,
  historyWindow,
  parseHistoryFilters,
  SEARCH_MAX_LENGTH,
} from "@/lib/vendor-orders/filters";

const BOOTH = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const NOW = new Date("2026-06-12T05:00:00Z");

describe("active, paid and since filters", () => {
  it("parses them and writes them back", () => {
    const f = parseHistoryFilters({
      status: "active",
      payment: "paid",
      since: "2026-06-10T03:04:05Z",
    });
    expect(f).toMatchObject({
      status: "active",
      payment: "paid",
      sinceIso: "2026-06-10T03:04:05.000Z",
    });
    expect(historySearchParams(f).toString()).toBe(
      "since=2026-06-10T03%3A04%3A05.000Z&status=active&payment=paid",
    );
  });

  it("ignores an unparsable since", () => {
    expect(parseHistoryFilters({ since: "soon" }).sinceIso).toBeUndefined();
  });

  it("lets since override the from date as the lower bound", () => {
    const f = parseHistoryFilters({
      from: "2026-06-01",
      to: "2026-06-12",
      since: "2026-06-10T03:04:05Z",
    });
    expect(historyWindow(f, NOW)).toEqual({
      fromIso: "2026-06-10T03:04:05.000Z",
      toExclusiveIso: "2026-06-12T16:00:00.000Z",
    });
  });
});

describe("parseHistoryFilters", () => {
  it("defaults to today, page 1 and no other filter", () => {
    expect(parseHistoryFilters({})).toEqual({
      boothId: undefined,
      range: "today",
      fromDate: undefined,
      toDate: undefined,
      sinceIso: undefined,
      status: undefined,
      payment: undefined,
      source: undefined,
      q: undefined,
      page: 1,
    });
  });

  it("accepts valid values", () => {
    const f = parseHistoryFilters({
      booth: BOOTH,
      range: "30d",
      status: "cancelled",
      payment: "claimed",
      source: "walkup",
      q: "  #0042 ",
      page: "3",
    });
    expect(f).toMatchObject({
      boothId: BOOTH,
      range: "30d",
      status: "cancelled",
      payment: "claimed",
      source: "walkup",
      q: "0042",
      page: 3,
    });
  });

  it("falls back to defaults for invalid values instead of throwing", () => {
    const f = parseHistoryFilters({
      booth: "not-a-uuid",
      range: "forever",
      status: "bogus",
      payment: "all",
      source: "fax",
      from: "2026-13-45",
      to: "yesterday",
      page: "-4",
    });
    expect(f).toMatchObject({
      boothId: undefined,
      range: "today",
      status: undefined,
      payment: undefined,
      source: undefined,
      fromDate: undefined,
      toDate: undefined,
      page: 1,
    });
    expect(parseHistoryFilters({ page: "abc" }).page).toBe(1);
    expect(parseHistoryFilters({ page: "2.5" }).page).toBe(1);
  });

  it("treats empty form values as unset", () => {
    const f = parseHistoryFilters({
      booth: "",
      status: "",
      q: "   ",
      page: "",
    });
    expect(f.boothId).toBeUndefined();
    expect(f.status).toBeUndefined();
    expect(f.q).toBeUndefined();
  });

  it("takes the first of a repeated parameter", () => {
    expect(parseHistoryFilters({ status: ["ready", "pending"] }).status).toBe(
      "ready",
    );
  });

  it("caps the search length", () => {
    const f = parseHistoryFilters({ q: "x".repeat(500) });
    expect(f.q).toHaveLength(SEARCH_MAX_LENGTH);
  });

  it("swaps an inverted date pair", () => {
    const f = parseHistoryFilters({ from: "2026-06-10", to: "2026-06-01" });
    expect(f.fromDate).toBe("2026-06-01");
    expect(f.toDate).toBe("2026-06-10");
  });
});

describe("historyWindow", () => {
  const base = parseHistoryFilters({});

  it("today starts at SGT midnight", () => {
    expect(historyWindow(base, NOW)).toEqual({
      fromIso: "2026-06-11T16:00:00.000Z",
      toExclusiveIso: null,
    });
  });

  it("7d and 30d count today as day one", () => {
    expect(historyWindow({ ...base, range: "7d" }, NOW).fromIso).toBe(
      "2026-06-05T16:00:00.000Z",
    );
    expect(historyWindow({ ...base, range: "30d" }, NOW).fromIso).toBe(
      "2026-05-13T16:00:00.000Z",
    );
  });

  it("all has no bounds", () => {
    expect(historyWindow({ ...base, range: "all" }, NOW)).toEqual({
      fromIso: null,
      toExclusiveIso: null,
    });
  });

  it("custom dates are SGT days and include the whole last day", () => {
    const f = parseHistoryFilters({ from: "2026-06-01", to: "2026-06-03" });
    expect(historyWindow(f, NOW)).toEqual({
      fromIso: "2026-05-31T16:00:00.000Z",
      toExclusiveIso: "2026-06-03T16:00:00.000Z",
    });
  });

  it("custom dates win over the range preset", () => {
    const f = parseHistoryFilters({ range: "all", from: "2026-06-01" });
    expect(historyWindow(f, NOW).fromIso).toBe("2026-05-31T16:00:00.000Z");
  });
});

describe("historySearchParams", () => {
  it("omits defaults", () => {
    expect(historySearchParams(parseHistoryFilters({})).toString()).toBe("");
  });

  it("round-trips filters and resets nothing unless overridden", () => {
    const f = parseHistoryFilters({
      range: "7d",
      status: "ready",
      q: "ann",
      page: "2",
    });
    const qs = historySearchParams(f).toString();
    expect(
      parseHistoryFilters(Object.fromEntries(new URLSearchParams(qs))),
    ).toEqual(f);
    expect(historySearchParams(f, { page: 1 }).has("page")).toBe(false);
  });

  it("emits dates instead of the range when dates are set", () => {
    const f = parseHistoryFilters({ range: "7d", from: "2026-06-01" });
    const params = historySearchParams(f);
    expect(params.get("from")).toBe("2026-06-01");
    expect(params.has("range")).toBe(false);
  });
});
