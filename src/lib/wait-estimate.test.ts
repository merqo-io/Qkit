import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { results, calls } = vi.hoisted(() => ({
  results: {} as Record<string, unknown>,
  calls: [] as [string, string, unknown[]][],
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: async () => ({
    from: (table: string) => {
      let key = table;
      const chain: Record<string, unknown> = new Proxy(
        {},
        {
          get(_, method: string) {
            if (method === "then") {
              return (resolve: (v: unknown) => void) => resolve(results[key]);
            }
            return (...args: unknown[]) => {
              if (method === "eq" && args[1] === "completed") key = "recent";
              // The keyset reader asks for more rows until a page is empty.
              if (method === "gt") key = "none";
              calls.push([table, method, args]);
              return chain;
            };
          },
        },
      );
      return chain;
    },
  }),
}));

import { loadMenuWaitLabel } from "./wait-estimate";

const waiting = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `o${i}`,
    status: i % 2 ? "preparing" : "pending",
    created_at: new Date().toISOString(),
    priority_bumped_at: null,
  }));
const finished = (n: number) =>
  Array.from({ length: n }, () => ({
    status: "completed",
    created_at: "2026-06-12T04:00:00Z",
    ready_at: "2026-06-12T04:02:00Z",
  }));
const settings = (over: object = {}) => ({
  data: {
    board_settings: {
      aging_min: 5,
      overdue_min: 10,
      sound_id: "chime",
      desktop_notify: false,
      undo_seconds: 4,
      daily_order_number_reset: false,
      ready_auto_clear_min: 3,
      default_prep_minutes: null,
      show_wait_estimate: true,
      ...over,
    },
  },
  error: null,
});

beforeEach(() => {
  calls.length = 0;
  Object.assign(results, {
    orders: { data: waiting(4), error: null },
    none: { data: [], error: null },
    recent: { data: finished(10), error: null },
    booths: { data: { vendor_id: "v" }, error: null },
    vendors: { data: { board_settings: null }, error: null },
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("loadMenuWaitLabel", () => {
  it("puts every waiting order ahead of the newcomer", async () => {
    // 4 waiting at 2 minutes each.
    await expect(loadMenuWaitLabel("b")).resolves.toBe("6-10 min");
  });

  it("reads only this booth and no customer data", async () => {
    await loadMenuWaitLabel("b");
    const booths = calls.filter(
      ([, m, a]) => m === "eq" && a[0] === "booth_id",
    );
    expect(booths.map(([, , a]) => a[1])).toEqual(["b", "b"]);
    const columns = calls
      .filter(([, m]) => m === "select")
      .map(([, , a]) => a[0]);
    expect(columns).toEqual([
      "id, status, created_at, priority_bumped_at",
      "status, created_at, ready_at",
      "vendor_id",
      "board_settings",
    ]);
  });

  it("uses the vendor's default prep time on a short history", async () => {
    results.recent = { data: [], error: null };
    results.vendors = settings({ default_prep_minutes: 5 });
    await expect(loadMenuWaitLabel("b")).resolves.toBe("15-25 min");
  });

  it("is null with too little history and no default", async () => {
    results.recent = { data: finished(9), error: null };
    await expect(loadMenuWaitLabel("b")).resolves.toBeNull();
  });

  it("is null when the vendor turned estimates off", async () => {
    results.vendors = settings({ show_wait_estimate: false });
    await expect(loadMenuWaitLabel("b")).resolves.toBeNull();
  });

  it.each(["orders", "recent", "booths", "vendors"])(
    "is null when the %s read fails",
    async (table) => {
      results[table] = { data: null, error: { message: "Unavailable" } };
      await expect(loadMenuWaitLabel("b")).resolves.toBeNull();
    },
  );
});
