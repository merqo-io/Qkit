import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  loadEntitlement: vi.fn(),
  insert: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  loadEntitlement: h.loadEntitlement,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () =>
    Promise.resolve({ from: () => ({ insert: h.insert }) }),
}));

import { createDiscountCode } from "./actions";

const input = { code: "test10", kind: "percent" as const, value: 10 };

beforeEach(() => {
  vi.clearAllMocks();
  h.insert.mockResolvedValue({ error: null });
  h.loadEntitlement.mockResolvedValue({
    user: { id: "v1" },
    entitlement: { discountCodes: true },
  });
});

describe("createDiscountCode", () => {
  it("inserts a normalised code for a paid vendor", async () => {
    expect(await createDiscountCode(input)).toEqual({ success: true });
    expect(h.insert).toHaveBeenCalledWith(
      expect.objectContaining({ code: "TEST10", kind: "percent", value: 10 }),
    );
  });

  it("refuses a free vendor without touching the table", async () => {
    h.loadEntitlement.mockResolvedValue({
      user: { id: "v1" },
      entitlement: { discountCodes: false },
    });
    const res = await createDiscountCode(input);
    expect(res.success).toBe(false);
    expect(h.insert).not.toHaveBeenCalled();
  });

  it("rejects a percent above 100", async () => {
    const res = await createDiscountCode({ ...input, value: 150 });
    expect(res.success).toBe(false);
    expect(h.insert).not.toHaveBeenCalled();
  });

  it("reports a duplicate code", async () => {
    h.insert.mockResolvedValue({ error: { code: "23505", message: "dup" } });
    expect(await createDiscountCode(input)).toEqual({
      success: false,
      error: "You already have that code.",
    });
  });
});
