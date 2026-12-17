import { describe, expect, it } from "vitest";
import { parseHistoryFilters } from "@/lib/vendor-orders/filters";
import {
  buildHistoryQuery,
  escapeLike,
  historyRangeBounds,
  searchOrFilter,
} from "@/lib/vendor-orders/query";

type Call = [string, ...unknown[]];

function recordingClient() {
  const calls: Call[] = [];
  const chain: Record<string, unknown> = {};
  for (const m of [
    "select",
    "in",
    "gte",
    "lt",
    "eq",
    "neq",
    "or",
    "order",
    "range",
  ]) {
    chain[m] = (...args: unknown[]) => {
      calls.push([m, ...args]);
      return chain;
    };
  }
  const client = {
    from: (table: string) => {
      calls.push(["from", table]);
      return chain;
    },
  };
  return { client: client as never, calls };
}

const NOW = new Date("2026-06-12T05:00:00Z");
const A = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const B = "9b2e6679-7425-40de-944b-e07fc1f90ae7";

describe("escapeLike", () => {
  it("escapes %, _ and backslash", () => {
    expect(escapeLike("50%_off\\")).toBe("50\\%\\_off\\\\");
  });

  it("neutralises the PostgREST * wildcard", () => {
    expect(escapeLike("a*b")).toBe("a_b");
  });
});

describe("searchOrFilter", () => {
  it("matches customer name and stored order number, quoted", () => {
    expect(searchOrFilter("ann")).toBe(
      'customer_name.ilike."%ann%",order_number.ilike."%ann%"',
    );
  });

  it("keeps commas, parentheses and quotes inside the value", () => {
    const out = searchOrFilter('a,b)"c%');
    expect(out).toBe(
      'customer_name.ilike."%a,b)\\"c\\\\%%",order_number.ilike."%a,b)\\"c\\\\%%"',
    );
  });
});

describe("historyRangeBounds", () => {
  it("is 25 rows per page", () => {
    expect(historyRangeBounds(1)).toEqual({ from: 0, to: 24 });
    expect(historyRangeBounds(3)).toEqual({ from: 50, to: 74 });
  });
});

describe("buildHistoryQuery", () => {
  it("scopes to own booths, counts exactly and orders newest first", () => {
    const { client, calls } = recordingClient();
    buildHistoryQuery(client, {
      boothIds: [A, B],
      filters: parseHistoryFilters({ range: "all", page: "2" }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(calls[0]).toEqual(["from", "orders"]);
    expect(calls[1][2]).toEqual({ count: "exact" });
    expect(calls).toContainEqual(["in", "booth_id", [A, B]]);
    expect(calls).toContainEqual(["order", "created_at", { ascending: false }]);
    expect(calls).toContainEqual(["range", 25, 49]);
    expect(calls.some((c) => c[0] === "gte")).toBe(false);
  });

  it("ignores a booth filter that is not the vendor's own", () => {
    const { client, calls } = recordingClient();
    buildHistoryQuery(client, {
      boothIds: [A],
      filters: parseHistoryFilters({ booth: B }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(calls).toContainEqual(["in", "booth_id", [A]]);
  });

  it("narrows to one own booth", () => {
    const { client, calls } = recordingClient();
    buildHistoryQuery(client, {
      boothIds: [A, B],
      filters: parseHistoryFilters({ booth: B }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(calls).toContainEqual(["in", "booth_id", [B]]);
  });

  it("applies status, payment, source and search filters", () => {
    const { client, calls } = recordingClient();
    buildHistoryQuery(client, {
      boothIds: [A],
      filters: parseHistoryFilters({
        status: "cancelled",
        payment: "pending",
        source: "qr",
        q: "50%",
      }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(calls).toContainEqual(["eq", "status", "cancelled"]);
    expect(calls).toContainEqual(["eq", "payment_status", "pending"]);
    expect(calls).toContainEqual(["eq", "source", "qr"]);
    expect(calls).toContainEqual(["or", searchOrFilter("50%")]);
  });

  it("maps active to not cancelled, paid to collected payments and since to an exact bound", () => {
    const { client, calls } = recordingClient();
    buildHistoryQuery(client, {
      boothIds: [A],
      filters: parseHistoryFilters({
        status: "active",
        payment: "paid",
        since: "2026-06-10T03:04:05.000Z",
      }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(calls).toContainEqual(["neq", "status", "cancelled"]);
    expect(calls).toContainEqual([
      "in",
      "payment_status",
      ["confirmed", "not_required"],
    ]);
    expect(calls).toContainEqual([
      "gte",
      "created_at",
      "2026-06-10T03:04:05.000Z",
    ]);
  });

  it("applies SGT day bounds on created_at", () => {
    const { client, calls } = recordingClient();
    buildHistoryQuery(client, {
      boothIds: [A],
      filters: parseHistoryFilters({ from: "2026-06-01", to: "2026-06-03" }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(calls).toContainEqual([
      "gte",
      "created_at",
      "2026-05-31T16:00:00.000Z",
    ]);
    expect(calls).toContainEqual([
      "lt",
      "created_at",
      "2026-06-03T16:00:00.000Z",
    ]);
  });

  it("never reaches past the plan floor", () => {
    const { client, calls } = recordingClient();
    buildHistoryQuery(client, {
      boothIds: [A],
      filters: parseHistoryFilters({ range: "all" }),
      windowFloorIso: "2026-06-10T16:00:00.000Z",
      now: NOW,
    });
    expect(calls).toContainEqual([
      "gte",
      "created_at",
      "2026-06-10T16:00:00.000Z",
    ]);
  });

  it("keeps the later of the range start and the plan floor", () => {
    const { client, calls } = recordingClient();
    buildHistoryQuery(client, {
      boothIds: [A],
      filters: parseHistoryFilters({ range: "today" }),
      windowFloorIso: "2026-06-10T16:00:00.000Z",
      now: NOW,
    });
    expect(calls).toContainEqual([
      "gte",
      "created_at",
      "2026-06-11T16:00:00.000Z",
    ]);
  });
});
