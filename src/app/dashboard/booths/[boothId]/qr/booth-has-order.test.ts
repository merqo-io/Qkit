import { describe, expect, it, vi } from "vitest";
import { boothHasOrder } from "./booth-has-order";

function clientWith(rows: { id: string }[]) {
  const eq = vi.fn();
  const query = {
    select: () => query,
    eq: eq.mockImplementation(() => query),
    limit: () => Promise.resolve({ data: rows }),
  };
  return {
    client: { from: () => query } as unknown as Parameters<
      typeof boothHasOrder
    >[0],
    eq,
  };
}

describe("boothHasOrder", () => {
  it("is true when the booth has only a test order", async () => {
    const { client } = clientWith([{ id: "t1" }]);
    expect(await boothHasOrder(client, "b1")).toBe(true);
  });

  it("is false with no orders", async () => {
    const { client } = clientWith([]);
    expect(await boothHasOrder(client, "b1")).toBe(false);
  });

  it("filters by booth only, never by is_test", async () => {
    const { client, eq } = clientWith([]);
    await boothHasOrder(client, "b1");
    expect(eq.mock.calls).toEqual([["booth_id", "b1"]]);
  });
});
