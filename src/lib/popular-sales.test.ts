import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { result, calls } = vi.hoisted(() => ({
  result: { current: {} as unknown },
  calls: [] as [string, unknown[]][],
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: async () => ({
    from: () => {
      const chain: Record<string, unknown> = new Proxy(
        {},
        {
          get(_, method: string) {
            if (method === "then") {
              return (resolve: (v: unknown) => void) => resolve(result.current);
            }
            return (...args: unknown[]) => {
              calls.push([method, args]);
              return chain;
            };
          },
        },
      );
      return chain;
    },
  }),
}));

import { loadPopularSales } from "./popular-sales";

const line = (menuItemId: string, quantity: number) => ({
  menuItemId,
  name: menuItemId,
  quantity,
});

beforeEach(() => {
  calls.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("loadPopularSales", () => {
  it("adds up quantities over the booth's orders, dropping bad lines", async () => {
    result.current = {
      data: [
        { items: [line("a", 2), line("b", 1)] },
        { items: [line("a", 3), { quantity: 4 }] },
        { items: null },
      ],
      error: null,
    };
    await expect(loadPopularSales("booth")).resolves.toEqual({
      orders: 3,
      quantities: new Map([
        ["a", 5],
        ["b", 1],
      ]),
    });
  });

  it("asks only for item lines of recent orders that were not cancelled", async () => {
    result.current = { data: [], error: null };
    await loadPopularSales("booth");
    expect(calls).toContainEqual(["select", ["items"]]);
    expect(calls).toContainEqual(["eq", ["booth_id", "booth"]]);
    expect(calls).toContainEqual(["neq", ["status", "cancelled"]]);
    expect(calls).toContainEqual(["limit", [200]]);
    const [, [column, since]] = calls.find(([m]) => m === "gte")!;
    expect(column).toBe("created_at");
    const days = (Date.now() - Date.parse(since as string)) / 86_400_000;
    expect(days).toBeCloseTo(30, 1);
  });

  it("is null and logged when the read fails", async () => {
    result.current = { data: null, error: { message: "Unavailable" } };
    await expect(loadPopularSales("booth")).resolves.toBeNull();
    expect(console.error).toHaveBeenCalledWith(
      "popular items read failed",
      "Unavailable",
    );
  });
});
