import { describe, expect, it } from "vitest";
import {
  chipOf,
  chipOverrides,
  historyKindMatches,
  historySearchParams,
  historyWindow,
  overviewBackHref,
  parseHistoryFilters,
  SEARCH_MAX_LENGTH,
  drilldownRangeLabel,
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
      untilIso: undefined,
      kind: undefined,
      back: undefined,
      day: undefined,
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

  it("today starts at the 04:00 SGT business-day start", () => {
    expect(historyWindow(base, NOW)).toEqual({
      fromIso: "2026-06-11T20:00:00.000Z",
      toExclusiveIso: null,
    });
  });

  it("7d and 30d count today as day one", () => {
    expect(historyWindow({ ...base, range: "7d" }, NOW).fromIso).toBe(
      "2026-06-05T20:00:00.000Z",
    );
    expect(historyWindow({ ...base, range: "30d" }, NOW).fromIso).toBe(
      "2026-05-13T20:00:00.000Z",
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

describe("until, kind, back and day", () => {
  it("parses and writes them back", () => {
    const f = parseHistoryFilters({
      since: "2026-06-10T03:00:00Z",
      until: "2026-06-11T03:00:00Z",
      kind: "none",
      back: "overview",
      day: "2026-06-10",
    });
    expect(f.untilIso).toBe("2026-06-11T03:00:00.000Z");
    expect(f.kind).toBe("none");
    expect(f.back).toBe("overview");
    expect(f.day).toBe("2026-06-10");
    expect(
      parseHistoryFilters(Object.fromEntries(historySearchParams(f))),
    ).toEqual(f);
  });

  it("ignores unparsable or unknown values", () => {
    const f = parseHistoryFilters({
      until: "later",
      kind: "cash",
      back: "elsewhere",
      day: "2026-02-31",
    });
    expect(f.untilIso).toBeUndefined();
    expect(f.kind).toBeUndefined();
    expect(f.back).toBeUndefined();
    expect(f.day).toBeUndefined();
  });

  it("lets until override the to date as the exclusive upper bound", () => {
    const w = historyWindow(
      parseHistoryFilters({
        to: "2026-06-12",
        until: "2026-06-11T03:00:00Z",
      }),
      NOW,
    );
    expect(w.toExclusiveIso).toBe("2026-06-11T03:00:00.000Z");
  });

  it("matches kind, with none meaning no method", () => {
    expect(historyKindMatches(undefined, null)).toBe(true);
    expect(historyKindMatches("none", null)).toBe(true);
    expect(historyKindMatches("none", "paynow")).toBe(false);
    expect(historyKindMatches("paynow", "paynow")).toBe(true);
    expect(historyKindMatches("pointer", "paynow")).toBe(false);
  });

  it("links back to the overview with booth and day", () => {
    expect(
      overviewBackHref(
        parseHistoryFilters({ booth: BOOTH, day: "2026-06-10" }),
      ),
    ).toBe(`/dashboard/insights?view=overview&booth=${BOOTH}&day=2026-06-10`);
    expect(overviewBackHref(parseHistoryFilters({}))).toBe(
      "/dashboard/insights?view=overview",
    );
  });
});

describe("statement chips", () => {
  it("reads the closest chip from the filters", () => {
    expect(chipOf(parseHistoryFilters({}))).toBe("all");
    expect(chipOf(parseHistoryFilters({ kind: "paynow" }))).toBe("paynow");
    expect(chipOf(parseHistoryFilters({ kind: "none" }))).toBe("counter");
    expect(chipOf(parseHistoryFilters({ payment: "claimed" }))).toBe("check");
    expect(chipOf(parseHistoryFilters({ status: "cancelled" }))).toBe("cancel");
  });

  it("replaces status, payment and kind and returns to page 1", () => {
    const base = parseHistoryFilters({
      status: "active",
      payment: "paid",
      kind: "paynow",
      page: "3",
    });
    const next = historySearchParams(base, chipOverrides("check"));
    expect(next.toString()).toBe("status=active&payment=claimed");
    expect(historySearchParams(base, chipOverrides("all")).toString()).toBe("");
  });

  it("keeps Today on the previous business day before 04:00 SGT", () => {
    const early = new Date("2026-06-11T19:30:00Z");
    expect(
      historyWindow(parseHistoryFilters({ range: "today" }), early).fromIso,
    ).toBe("2026-06-10T20:00:00.000Z");
  });
});

describe("drilldownRangeLabel", () => {
  const base = parseHistoryFilters({});
  it("names a clicked business day", () => {
    expect(
      drilldownRangeLabel({
        ...base,
        sinceIso: "2026-12-16T20:00:00.000Z",
        untilIso: "2026-12-17T20:00:00.000Z",
      }),
    ).toBe("Thu 17 Dec");
  });
  it("names a clicked hour", () => {
    expect(
      drilldownRangeLabel({
        ...base,
        sinceIso: "2026-12-17T11:00:00.000Z",
        untilIso: "2026-12-17T12:00:00.000Z",
      }),
    ).toBe("Thu 17 Dec, 7 pm");
  });
  it("does not call an off-boundary 24h span a business day", () => {
    expect(
      drilldownRangeLabel({
        ...base,
        sinceIso: "2026-12-17T00:00:00.000Z",
        untilIso: "2026-12-18T00:00:00.000Z",
      }),
    ).toBeNull();
  });
  it("does not call a short on-boundary span a business day", () => {
    expect(
      drilldownRangeLabel({
        ...base,
        sinceIso: "2026-12-16T20:00:00.000Z",
        untilIso: "2026-12-17T08:00:00.000Z",
      }),
    ).toBeNull();
  });
  it("returns null without a bounded drill-down", () => {
    expect(drilldownRangeLabel(base)).toBeNull();
    expect(
      drilldownRangeLabel({ ...base, sinceIso: "2026-12-16T20:00:00.000Z" }),
    ).toBeNull();
  });
});
