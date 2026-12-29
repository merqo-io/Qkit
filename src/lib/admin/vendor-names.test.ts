import { describe, it, expect, vi } from "vitest";
import { vendorStallNames } from "./vendor-names";

type Answer = {
  data: { vendor_id: string; stall_name: string }[] | null;
  error: { message: string } | null;
};

// Only `select` and `in` exist, so any write or RPC fails the test.
function client(answer: (ids: string[]) => Answer) {
  const asked = vi.fn(async (_column: string, ids: string[]) => answer(ids));
  const supabase = {
    schema: () => ({ from: () => ({ select: () => ({ in: asked }) }) }),
  };
  return { supabase: supabase as never, asked };
}

const named = (ids: string[]): Answer => ({
  data: ids.map((id) => ({ vendor_id: id, stall_name: `Stall ${id}` })),
  error: null,
});

describe("vendorStallNames", () => {
  it("reads one name per unique vendor id", async () => {
    const { supabase, asked } = client(named);
    const result = await vendorStallNames(supabase, ["v1", "v2", "v1"]);
    expect([...result]).toEqual([
      ["v1", "Stall v1"],
      ["v2", "Stall v2"],
    ]);
    expect(asked).toHaveBeenCalledExactlyOnceWith("vendor_id", ["v1", "v2"]);
  });

  it("calls a vendor without a profile unknown", async () => {
    const { supabase } = client(() => ({ data: [], error: null }));
    const result = await vendorStallNames(supabase, ["v1"]);
    expect(result.get("v1")).toBe("Unknown vendor");
  });

  it("asks in batches, so more than 1,000 vendors all get their name", async () => {
    const { supabase, asked } = client(named);
    const ids = Array.from({ length: 1201 }, (_, i) => `v${i}`);
    const result = await vendorStallNames(supabase, ids);
    expect(result.get("v1200")).toBe("Stall v1200");
    expect(asked).toHaveBeenCalledTimes(13);
    expect(Math.max(...asked.mock.calls.map(([, b]) => b.length))).toBe(100);
  });

  it("reads nothing for an empty list", async () => {
    const { supabase, asked } = client(named);
    expect((await vendorStallNames(supabase, [])).size).toBe(0);
    expect(asked).not.toHaveBeenCalled();
  });

  it("throws when the read fails, rather than calling everyone unknown", async () => {
    const { supabase } = client(() => ({
      data: null,
      error: { message: "denied" },
    }));
    await expect(vendorStallNames(supabase, ["v1"])).rejects.toThrow("denied");
  });
});
