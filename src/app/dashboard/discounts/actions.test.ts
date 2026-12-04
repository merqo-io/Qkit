import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  loadEntitlement: vi.fn(),
  insert: vi.fn(),
  menu: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  loadEntitlement: h.loadEntitlement,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () =>
    Promise.resolve({
      from: (table: string) =>
        table === "booths"
          ? {
              select: () => ({
                eq: () => ({ maybeSingle: () => h.menu() }),
              }),
            }
          : { insert: h.insert },
    }),
}));

import { createDiscountCode } from "./actions";

const input = { code: "test10", kind: "percent" as const, value: 10 };

beforeEach(() => {
  vi.clearAllMocks();
  h.insert.mockResolvedValue({ error: null });
  h.menu.mockResolvedValue({
    data: {
      menu_items: [
        { id: "latte", name: "Latte", price_cents: 550, available: true },
        { id: "water", name: "Water", available: true },
      ],
    },
  });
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

  const BOOTH = "6f1c1c3e-3b53-4f6e-9a0e-6a3a5a0b7a11";

  it("limits a percent code to one booth", async () => {
    await createDiscountCode({ ...input, boothId: BOOTH });
    expect(h.insert).toHaveBeenCalledWith(
      expect.objectContaining({ booth_id: BOOTH, item_id: null, value: 10 }),
    );
  });

  it("stores a free item code with no value", async () => {
    const res = await createDiscountCode({
      code: "freelatte",
      kind: "free_item",
      boothId: BOOTH,
      itemId: "latte",
    });
    expect(res).toEqual({ success: true });
    expect(h.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "free_item",
        value: null,
        booth_id: BOOTH,
        item_id: "latte",
      }),
    );
  });

  it("rejects a free item code without a booth", async () => {
    const res = await createDiscountCode({
      code: "freelatte",
      kind: "free_item",
      itemId: "latte",
    });
    expect(res.success).toBe(false);
    expect(h.insert).not.toHaveBeenCalled();
  });

  it("rejects an item that is not on the booth menu or has no price", async () => {
    for (const itemId of ["ghost", "water"]) {
      const res = await createDiscountCode({
        code: "freebie",
        kind: "free_item",
        boothId: BOOTH,
        itemId,
      });
      expect(res.success).toBe(false);
    }
    expect(h.insert).not.toHaveBeenCalled();
  });
});
