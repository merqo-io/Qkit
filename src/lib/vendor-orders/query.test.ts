import { describe, expect, it } from "vitest";
import { parseHistoryFilters } from "@/lib/vendor-orders/filters";
import { REAL_ORDER_FILTER } from "@/lib/vendor-orders/real-orders";
import {
  STATEMENT_CHUNK,
  readStatementRows,
  buildStatementQuery,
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
    "is",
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

describe("buildStatementQuery", () => {
  it("scopes to own booths and orders newest first up to the row cap", () => {
    const { client, calls } = recordingClient();
    buildStatementQuery(client, {
      boothIds: [A, B],
      filters: parseHistoryFilters({ range: "all" }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(calls[0]).toEqual(["from", "orders"]);
    expect(calls).toContainEqual(["in", "booth_id", [A, B]]);
    expect(calls).toContainEqual(["order", "created_at", { ascending: false }]);
    expect(calls).toContainEqual(["range", 0, STATEMENT_CHUNK - 1]);
    expect(calls.some((c) => c[0] === "gte")).toBe(false);
  });

  it("ignores a booth filter that is not the vendor's own", () => {
    const { client, calls } = recordingClient();
    buildStatementQuery(client, {
      boothIds: [A],
      filters: parseHistoryFilters({ booth: B }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(calls).toContainEqual(["in", "booth_id", [A]]);
  });

  it("narrows to one own booth", () => {
    const { client, calls } = recordingClient();
    buildStatementQuery(client, {
      boothIds: [A, B],
      filters: parseHistoryFilters({ booth: B }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(calls).toContainEqual(["in", "booth_id", [B]]);
  });

  it("applies status, payment and source filters", () => {
    const { client, calls } = recordingClient();
    buildStatementQuery(client, {
      boothIds: [A],
      filters: parseHistoryFilters({
        status: "cancelled",
        payment: "pending",
        source: "qr",
      }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(calls).toContainEqual(["eq", "status", "cancelled"]);
    expect(calls).toContainEqual(["eq", "payment_status", "pending"]);
    expect(calls).toContainEqual(["eq", "source", "qr"]);
  });

  it("maps active to not cancelled, paid to collected payments and since to an exact bound", () => {
    const { client, calls } = recordingClient();
    buildStatementQuery(client, {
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
    buildStatementQuery(client, {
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
    buildStatementQuery(client, {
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
    buildStatementQuery(client, {
      boothIds: [A],
      filters: parseHistoryFilters({ range: "today" }),
      windowFloorIso: "2026-06-10T16:00:00.000Z",
      now: NOW,
    });
    expect(calls).toContainEqual([
      "gte",
      "created_at",
      "2026-06-11T20:00:00.000Z",
    ]);
  });

  it("maps kind=paynow to an equality and kind=none to IS NULL", () => {
    const paynow = recordingClient();
    buildStatementQuery(paynow.client, {
      boothIds: [A],
      filters: parseHistoryFilters({ kind: "paynow" }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(paynow.calls).toContainEqual([
      "eq",
      "payment_method_kind",
      "paynow",
    ]);

    const none = recordingClient();
    buildStatementQuery(none.client, {
      boothIds: [A],
      filters: parseHistoryFilters({ kind: "none" }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(none.calls).toContainEqual(["is", "payment_method_kind", null]);
    expect(
      none.calls.some((c) => c[0] === "eq" && c[1] === "payment_method_kind"),
    ).toBe(false);
  });

  it("uses an exact until bound over the to date", () => {
    const { client, calls } = recordingClient();
    buildStatementQuery(client, {
      boothIds: [A],
      filters: parseHistoryFilters({
        to: "2026-06-03",
        until: "2026-06-02T01:00:00.000Z",
      }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(calls).toContainEqual([
      "lt",
      "created_at",
      "2026-06-02T01:00:00.000Z",
    ]);
  });

  it("never filters on search text, which is matched after the read", () => {
    const { client, calls } = recordingClient();
    buildStatementQuery(client, {
      boothIds: [A],
      filters: parseHistoryFilters({ q: "kopi" }),
      windowFloorIso: null,
      now: NOW,
    });
    expect(calls.filter((c) => c[0] === "or")).toEqual([
      ["or", REAL_ORDER_FILTER],
    ]);
  });
});

describe("readStatementRows", () => {
  const chunkOf = (n: number) => Array.from({ length: n }, (_, i) => i);

  it("pages past the single-response cap, fetching later chunks together, and stops on a short chunk", async () => {
    const offsets: number[] = [];
    const out = await readStatementRows(
      async (offset) => {
        offsets.push(offset);
        return { data: chunkOf(offset === 2000 ? 40 : 1000), error: null };
      },
      5000,
      1000,
    );
    expect(offsets.sort((a, b) => a - b)).toEqual([0, 1000, 2000, 3000, 4000]);
    expect(out.rows).toHaveLength(2040);
    expect(out.truncated).toBe(false);
  });

  it("reports truncation when the limit ends the read", async () => {
    const out = await readStatementRows(
      async () => ({ data: chunkOf(1000), error: null }),
      3000,
      1000,
    );
    expect(out.rows).toHaveLength(3000);
    expect(out.truncated).toBe(true);
  });

  it("surfaces a read error", async () => {
    const out = await readStatementRows(
      async () => ({ data: null, error: { message: "boom" } }),
      3000,
      1000,
    );
    expect(out.error).toBe("boom");
  });
});

describe("buildStatementQuery and abandoned checkouts", () => {
  const read = (params: Record<string, string>, includeAbandoned?: boolean) => {
    const { client, calls } = recordingClient();
    buildStatementQuery(client, {
      boothIds: [A],
      filters: parseHistoryFilters(params),
      windowFloorIso: null,
      now: NOW,
      includeAbandoned,
    });
    return calls;
  };

  it("leaves them out unless asked, whatever the status", () => {
    for (const status of ["cancelled", "active", "completed"]) {
      expect(read({ status })).toContainEqual(["or", REAL_ORDER_FILTER]);
    }
    expect(read({})).toContainEqual(["or", REAL_ORDER_FILTER]);
  });

  it("drops the filter when asked, keeping the status and test filters", () => {
    const calls = read({ status: "cancelled" }, true);
    expect(calls.some((c) => c[0] === "or")).toBe(false);
    expect(calls).toContainEqual(["eq", "status", "cancelled"]);
    expect(calls).toContainEqual(["eq", "is_test", false]);
  });
});
