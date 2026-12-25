import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types";
import { PAGE_SIZE, fetchInsightOrders, hasAnyOrder } from "./overview-orders";

function client(total: number, failAt?: number) {
  const calls: { from: number; to: number }[] = [];
  const query = {
    select: vi.fn(() => query),
    in: vi.fn(() => query),
    eq: vi.fn((_column: string, _value: unknown) => query),
    gte: vi.fn(() => query),
    or: vi.fn(() => query),
    order: vi.fn((_column: string) => query),
    range: vi.fn((from: number, to: number) => {
      calls.push({ from, to });
      const rows =
        failAt !== undefined && from >= failAt
          ? null
          : Array.from(
              { length: Math.max(0, Math.min(to + 1, total) - from) },
              (_, i) => ({
                id: `o${from + i}`,
                items: [],
                status: "completed",
                total_cents: 100,
                created_at: "2026-12-01T00:00:00Z",
              }),
            );
      return Promise.resolve({
        data: rows,
        error: rows ? null : { message: "boom" },
      });
    }),
  };
  return {
    db: { from: () => query } as unknown as SupabaseClient<Database>,
    query,
    calls,
  };
}

describe("fetchInsightOrders", () => {
  it("pages past the 1000-row cap and keeps every order", async () => {
    const { db, calls } = client(2500);
    const rows = await fetchInsightOrders(db, ["b"], "2026-09-01T00:00:00Z");
    expect(rows).toHaveLength(2500);
    expect(calls.slice(0, 3)).toEqual([
      { from: 0, to: PAGE_SIZE - 1 },
      { from: 1000, to: 1999 },
      { from: 2000, to: 2999 },
    ]);
    expect(calls).toHaveLength(5);
  });

  it("orders by created_at then id so pages never overlap", async () => {
    const { db, query } = client(10);
    await fetchInsightOrders(db, ["b"], "2026-09-01T00:00:00Z");
    expect(query.order.mock.calls.map((c) => c[0])).toEqual([
      "created_at",
      "id",
    ]);
  });

  it("stops after an exact-multiple page that is followed by an empty one", async () => {
    const { db, calls } = client(1000);
    expect(await fetchInsightOrders(db, ["b"], "x")).toHaveLength(1000);
    expect(calls).toHaveLength(5);
  });

  it("fails rather than returning partial data when a later page errors", async () => {
    const { db } = client(2500, 1000);
    await expect(fetchInsightOrders(db, ["b"], "x")).rejects.toThrow();
  });

  it("reads a single page when the first is short", async () => {
    const { db, calls } = client(40);
    expect(await fetchInsightOrders(db, ["b"], "x")).toHaveLength(40);
    expect(calls).toHaveLength(1);
  });

  it("leaves test orders out", async () => {
    const { db, query } = client(5);
    await fetchInsightOrders(db, ["b"], "x");
    expect(query.eq).toHaveBeenCalledWith("is_test", false);
  });

  it("skips the read when there are no booths", async () => {
    const { db, query } = client(5);
    expect(await fetchInsightOrders(db, [], "x")).toEqual([]);
    expect(query.range).not.toHaveBeenCalled();
  });
});

describe("hasAnyOrder", () => {
  it("does not read without booths and throws when the read fails", async () => {
    const chain = {
      select: () => chain,
      in: () => chain,
      eq: () => chain,
      or: () => chain,
      limit: () => Promise.resolve({ data: null, error: { message: "boom" } }),
    };
    const db = { from: () => chain } as unknown as SupabaseClient<Database>;
    expect(await hasAnyOrder(db, [])).toBe(false);
    await expect(hasAnyOrder(db, ["b"])).rejects.toThrow();
  });
});
