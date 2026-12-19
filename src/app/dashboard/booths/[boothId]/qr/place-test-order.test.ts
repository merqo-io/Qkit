import { describe, expect, it, vi, beforeEach } from "vitest";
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

  it("asks for an item without required options when every item has them", async () => {
    const group = {
      id: "g1",
      label: "Size",
      choices: [{ id: "c1", label: "Large" }],
    };
    boothMock.mockResolvedValue({
      data: {
        menu_items: [{ ...MENU[0], option_groups: [group] }],
        payment: { kind: "none" },
        is_active: true,
      },
    });
    const res = await placeTestOrder(BOOTH_ID);
    expect(res).toEqual({
      success: false,
      error: "Add an item without required options first.",
    });
    expect(rpcMock).not.toHaveBeenCalled();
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
    expect(res).toEqual({ success: true, data: { orderNumber: "0001" } });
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
