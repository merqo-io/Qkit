import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_BOARD_SETTINGS } from "@/lib/types";
import { REAL_ORDER_FILTER } from "@/lib/vendor-orders/real-orders";
import { loadPopularSales } from "./popular-sales";
import { loadMenuWaitLabel } from "./wait-estimate";

const { rows, calls } = vi.hoisted(() => ({
  rows: {} as Record<string, unknown>,
  calls: [] as unknown[][],
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: async () => ({
    from: (table: string) => {
      let key = table;
      const get = (_: object, method: string) =>
        method === "then"
          ? (resolve: (v: unknown) => void) => resolve(rows[key])
          : (...args: unknown[]) => {
              if (args[1] === "completed") key = "recent";
              if (method === "gt") key = "none";
              calls.push([method, ...args]);
              return chain;
            };
      const chain: object = new Proxy({}, { get });
      return chain;
    },
  }),
}));

const ok = (data: unknown) => ({ data, error: null });
const bad = { data: null, error: { message: "Unavailable" } };
const order = { status: "preparing", created_at: new Date().toISOString() };
const done = {
  status: "completed",
  created_at: "2026-06-12T04:00:00Z",
  ready_at: "2026-06-12T04:02:00Z",
};
const past = (n: number) => ok(Array(n).fill(done));
const vendor = (over: object) =>
  ok({ board_settings: { ...DEFAULT_BOARD_SETTINGS, ...over } });
const short = { recent: ok([]), vendors: vendor({ default_prep_minutes: 5 }) };
const off = { vendors: vendor({ show_wait_estimate: false }) };
const sold = (id: string, n = 1) => ({ menuItemId: id, name: id, quantity: n });

beforeEach(() => {
  calls.length = 0;
  Object.assign(rows, {
    orders: ok([1, 2, 3, 4].map((id) => ({ ...order, id: `o${id}` }))),
    none: ok([]),
    recent: past(10),
    booths: ok({ vendor_id: "v" }),
    vendors: ok({ board_settings: null }),
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("loadMenuWaitLabel", () => {
  it.each([
    ["every waiting order is ahead", {}, "6-10 min"],
    ["the default prep time applies", short, "15-25 min"],
    ["history is too thin", { recent: past(9) }, null],
    ["estimates are off", off, null],
    ["the queue read fails", { orders: bad }, null],
    ["the history read fails", { recent: bad }, null],
    ["the booth read fails", { booths: bad }, null],
    ["the settings read fails", { vendors: bad }, null],
  ])("answers for when %s", async (_, over, label) => {
    Object.assign(rows, over);
    await expect(loadMenuWaitLabel("b")).resolves.toBe(label);
  });

  it("reads only this booth and no customer data", async () => {
    await loadMenuWaitLabel("b");
    const booths = calls.filter(([, column]) => column === "booth_id");
    expect(booths.map(([, , id]) => id)).toEqual(["b", "b"]);
    expect(calls.filter(([m]) => m === "select").map(([, c]) => c)).toEqual([
      "id, status, created_at, priority_bumped_at",
      "status, created_at, ready_at",
      "vendor_id",
      "board_settings",
    ]);
  });
});

describe("loadPopularSales", () => {
  it("adds up this booth's recent uncancelled item lines", async () => {
    rows.orders = ok([
      { items: [sold("a", 2), sold("b", 1)] },
      { items: [sold("a", 3), { quantity: 4 }] },
      { items: null },
    ]);
    const quantities = new Map(Object.entries({ a: 5, b: 1 }));
    const sales = await loadPopularSales("b");
    expect(sales).toEqual({ orders: 3, quantities });
    expect(console.error).not.toHaveBeenCalled();
    expect(calls).toEqual(
      expect.arrayContaining([
        ["select", "items"],
        ["eq", "booth_id", "b"],
        ["neq", "status", "cancelled"],
        ["eq", "is_test", false],
        ["or", REAL_ORDER_FILTER],
        ["order", "created_at", { ascending: false }],
        ["limit", 200],
      ]),
    );
    const since = calls.find(([m]) => m === "gte")![2] as string;
    expect((Date.now() - Date.parse(since)) / 86_400_000).toBeCloseTo(30, 1);
  });

  it.each([
    ["fails", () => bad, "read failed"],
    ["throws", () => Promise.reject(new Error()), "request failed"],
    ["never answers", () => new Promise(() => {}), "timed out"],
  ])("is null and logged when the read %s", async (_, answer, log) => {
    vi.useFakeTimers();
    rows.orders = answer();
    const sales = loadPopularSales("b");
    await vi.advanceTimersByTimeAsync(5000);
    await expect(sales).resolves.toBeNull();
    expect(vi.mocked(console.error).mock.calls[0][0]).toContain(log);
  });
});
