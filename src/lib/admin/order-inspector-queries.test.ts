import { describe, expect, it } from "vitest";
import {
  BOOTH_SEARCH_CAP,
  parseOrderSearch,
} from "@/lib/admin/order-inspector";
import { searchOrders } from "@/lib/admin/order-inspector-queries";
import type { ServiceClient } from "@/lib/ops-events";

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
