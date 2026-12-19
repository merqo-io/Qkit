import { describe, expect, it, vi, beforeEach } from "vitest";
import { sampleMenuItems } from "@/lib/booth/sample-menu";
import { placeTestOrder } from "./place-test-order";

const { rpcMock, boothMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  boothMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: boothMock,
  };
  return {
    createServerClient: () =>
      Promise.resolve({ rpc: rpcMock, from: () => query }),
  };
});

const BOOTH_ID = "00000000-0000-4000-8000-000000000001";
const MENU = [
  { id: "m1", name: "Kopi", available: true, price_cents: 200 },
  { id: "m2", name: "Teh", available: true },
];

beforeEach(() => {
  rpcMock.mockReset();
  boothMock.mockReset();
});

describe("placeTestOrder", () => {
  it("rejects a malformed booth id without touching the database", async () => {
    expect(await placeTestOrder("nope")).toEqual({
      success: false,
      error: "Invalid booth",
    });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("fails when the booth is not the caller's", async () => {
    boothMock.mockResolvedValue({ data: null });
    const res = await placeTestOrder(BOOTH_ID);
    expect(res.success).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("refuses a booth that takes payment", async () => {
    boothMock.mockResolvedValue({
      data: { menu_items: MENU, payment: { kind: "paynow" }, is_active: true },
    });
    const res = await placeTestOrder(BOOTH_ID);
    expect(res.success).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("fails when no item is available", async () => {
    boothMock.mockResolvedValue({
      data: {
        menu_items: [{ ...MENU[0], available: false }],
        payment: { kind: "none" },
        is_active: true,
      },
    });
    const res = await placeTestOrder(BOOTH_ID);
    expect(res.success).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("refuses a paused booth", async () => {
    boothMock.mockResolvedValue({
      data: { menu_items: MENU, payment: { kind: "none" }, is_active: false },
    });
    const res = await placeTestOrder(BOOTH_ID);
    expect(res).toEqual({
      success: false,
      error: "Open your booth for orders first.",
    });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("prefers an item with no required options", async () => {
    const group = {
      id: "g1",
      label: "Size",
      choices: [{ id: "c1", label: "Large" }],
    };
    boothMock.mockResolvedValue({
      data: {
        menu_items: [{ ...MENU[0], option_groups: [group] }, MENU[1]],
        payment: { kind: "none" },
        is_active: true,
      },
    });
    rpcMock.mockResolvedValue({ data: { order_number: "0002" }, error: null });
    await placeTestOrder(BOOTH_ID);
    expect(rpcMock.mock.calls[0][1].p_items).toEqual([
      { menuItemId: "m2", name: "Teh", quantity: 1 },
    ]);
  });

  it("selects the first choice of each required group when every item has one", async () => {
    const group = {
      id: "g1",
      label: "Size",
      choices: [
        { id: "c1", label: "Large" },
        { id: "c2", label: "Small" },
      ],
    };
    boothMock.mockResolvedValue({
      data: {
        menu_items: [{ ...MENU[0], minOrderQty: 2, option_groups: [group] }],
        payment: { kind: "none" },
        is_active: true,
      },
    });
    rpcMock.mockResolvedValue({ data: { order_number: "0001" }, error: null });
    const res = await placeTestOrder(BOOTH_ID);
    expect(res).toEqual({ success: true, orderNumber: "0001" });
    expect(rpcMock.mock.calls[0][1].p_items).toEqual([
      {
        menuItemId: "m1",
        name: "Kopi",
        quantity: 2,
        options: [{ group: "Size", choice: "Large" }],
      },
    ]);
  });

  it("fails when a required group has no choices", async () => {
    const group = { id: "g1", label: "Size", choices: [] };
    boothMock.mockResolvedValue({
      data: {
        menu_items: [{ ...MENU[0], option_groups: [group] }],
        payment: { kind: "none" },
        is_active: true,
      },
    });
    const res = await placeTestOrder(BOOTH_ID);
    expect(res.success).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("orders from the seeded sample menu with every required group answered", async () => {
    const items = sampleMenuItems();
    for (const only of [
      items.find((m) => (m.option_groups ?? []).some((g) => !g.multiple)),
      items.find((m) => (m.option_groups ?? []).length === 0),
    ]) {
      if (!only) continue;
      boothMock.mockResolvedValue({
        data: {
          menu_items: [only],
          payment: { kind: "none" },
          is_active: true,
        },
      });
      rpcMock.mockResolvedValue({ data: { order_number: "S1" }, error: null });
      const res = await placeTestOrder(BOOTH_ID);
      expect(res.success).toBe(true);
      const line = rpcMock.mock.calls.at(-1)?.[1].p_items[0];
      const required = (only.option_groups ?? []).filter((g) => !g.multiple);
      expect(line.options ?? []).toHaveLength(required.length);
    }
  });

  it("accepts an item whose option groups are all optional multi-selects", async () => {
    const group = {
      id: "g1",
      label: "Toppings",
      multiple: true,
      choices: [{ id: "c1", label: "Pearls" }],
    };
    boothMock.mockResolvedValue({
      data: {
        menu_items: [{ ...MENU[0], option_groups: [group] }],
        payment: { kind: "none" },
        is_active: true,
      },
    });
    rpcMock.mockResolvedValue({ data: { order_number: "0001" }, error: null });
    const res = await placeTestOrder(BOOTH_ID);
    expect(res).toEqual({ success: true, orderNumber: "0001" });
  });

  it("places an unpaid TEST ORDER through the walk-up RPC", async () => {
    boothMock.mockResolvedValue({
      data: { menu_items: MENU, payment: { kind: "none" }, is_active: true },
    });
    rpcMock.mockResolvedValue({
      data: { order_number: "A7", access_token: "t" },
      error: null,
    });
    const res = await placeTestOrder(BOOTH_ID);
    expect(res).toEqual({ success: true, orderNumber: "A7" });
    expect(rpcMock).toHaveBeenCalledWith("place_walkup_order", {
      p_booth_id: BOOTH_ID,
      p_customer_name: "TEST ORDER",
      p_items: [{ menuItemId: "m1", name: "Kopi", quantity: 1 }],
      p_paid: false,
      p_is_test: true,
    });
  });

  it("returns a friendly error when the RPC fails", async () => {
    boothMock.mockResolvedValue({
      data: { menu_items: MENU, payment: { kind: "none" }, is_active: true },
    });
    rpcMock.mockResolvedValue({ data: null, error: { message: "boom" } });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await placeTestOrder(BOOTH_ID);
    expect(res).toEqual({
      success: false,
      error: "Could not place the test order. Please try again.",
    });
  });
});
