import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BOOTH_SEARCH_CAP,
  parseOrderSearch,
} from "@/lib/admin/order-inspector";
import { searchOrders } from "@/lib/admin/order-inspector-queries";
import { numberingBaselinesByBooth } from "@/lib/daily-order-number";
import { DEFAULT_BOARD_SETTINGS } from "@/lib/types";
import type { ServiceClient } from "@/lib/ops-events";

vi.mock("@/lib/daily-order-number", () => ({
  numberingBaselinesByBooth: vi.fn(),
}));

function boothsClient(count: number) {
  const limits: number[] = [];
  const ids = Array.from({ length: count }, (_, i) => ({ id: `b${i}` }));
  const builder = {
    select: () => builder,
    ilike: () => builder,
    limit: (n: number) => {
      limits.push(n);
      return Promise.resolve({ data: ids.slice(0, n), error: null });
    },
    in: () => builder,
    eq: () => builder,
    gte: () => builder,
    lt: () => builder,
    order: () => builder,
    range: () => builder,
    then: (resolve: (v: { data: never[]; error: null }) => void) =>
      resolve({ data: [], error: null }),
  };
  const client = { from: () => builder } as unknown as ServiceClient;
  return { client, limits };
}

const params = parseOrderSearch({ booth: "cafe" });

describe("searchOrders booth cap", () => {
  it("flags truncation when more booths match than the cap", async () => {
    const { client, limits } = boothsClient(BOOTH_SEARCH_CAP + 5);
    const result = await searchOrders(client, params);
    expect(limits[0]).toBe(BOOTH_SEARCH_CAP + 1);
    expect(result.boothCapped).toBe(true);
  });

  it("does not flag when the matches fit under the cap", async () => {
    const { client } = boothsClient(3);
    const result = await searchOrders(client, params);
    expect(result.boothCapped).toBe(false);
  });
});

describe("searchOrders customer numbers", () => {
  const orderRow = {
    id: "o1",
    booth_id: "b1",
    order_number: "0051",
    status: "ready",
    total_cents: 100,
    payment_status: "paid",
    print_status: "sent",
    created_at: new Date().toISOString(),
  };

  function listClient(boardSettings: unknown) {
    const tables: Record<string, unknown[]> = {
      orders: [orderRow],
      booths: [{ id: "b1", name: "Cart", vendor_id: "v1" }],
      vendors: [{ id: "v1", board_settings: boardSettings }],
    };
    const from = (table: string) => {
      const builder = {
        select: () => builder,
        in: () => builder,
        order: () => builder,
        range: () => builder,
        then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
          resolve({ data: tables[table], error: null }),
      };
      return builder;
    };
    return { from } as unknown as ServiceClient;
  }

  const search = parseOrderSearch({});

  beforeEach(() => {
    vi.mocked(numberingBaselinesByBooth).mockReset();
    vi.mocked(numberingBaselinesByBooth).mockResolvedValue({
      b1: { day: "0051", services: [] },
    });
  });

  it("ranks against the day baseline when the daily reset is on", async () => {
    const { rows } = await searchOrders(
      listClient({ ...DEFAULT_BOARD_SETTINGS, daily_order_number_reset: true }),
      search,
    );
    expect(rows[0].customerNumber).toBe("001");
    expect(numberingBaselinesByBooth).toHaveBeenCalledTimes(1);
  });

  it("leaves it null when the setting is off", async () => {
    const { rows } = await searchOrders(
      listClient({
        ...DEFAULT_BOARD_SETTINGS,
        daily_order_number_reset: false,
      }),
      search,
    );
    expect(rows[0].customerNumber).toBeNull();
    expect(numberingBaselinesByBooth).not.toHaveBeenCalled();
  });

  it("degrades to null when the baseline read throws", async () => {
    vi.mocked(numberingBaselinesByBooth).mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { rows } = await searchOrders(
      listClient({ ...DEFAULT_BOARD_SETTINGS, daily_order_number_reset: true }),
      search,
    );
    expect(rows[0].customerNumber).toBeNull();
  });
});
