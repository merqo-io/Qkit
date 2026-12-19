import { describe, expect, it, vi } from "vitest";
import { vendorHasOrders } from "./setup-checklist-data";

function clientWith(rows: unknown[]) {
  const eq = vi.fn();
  const query = {
    select: () => query,
    in: () => query,
    eq,
    limit: () => Promise.resolve({ data: rows }),
  };
  eq.mockReturnValue(query);
  const supabase = { from: () => query } as never;
  return { supabase, eq };
}

describe("vendorHasOrders", () => {
  it("only counts real orders in the fallback read", async () => {
    const { supabase, eq } = clientWith([{ id: "o1" }]);
    expect(await vendorHasOrders(supabase, ["b1"], false, false)).toBe(true);
    expect(eq).toHaveBeenCalledWith("is_test", false);
  });

  it("is false when only test orders exist", async () => {
    const { supabase } = clientWith([]);
    expect(await vendorHasOrders(supabase, ["b1"], false, false)).toBe(false);
  });
});
