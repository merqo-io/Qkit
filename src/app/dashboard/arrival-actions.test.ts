import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  loadOwnOrder: vi.fn(),
  failWithIncident: vi.fn(async (_a: string, _o: string, error: string) => ({
    success: false,
    error,
  })),
  readArrivalMethods: vi.fn(),
  recordAudit: vi.fn(),
  recordOrderStatusEvent: vi.fn(),
  booth: vi.fn(),
  update: vi.fn(),
  filters: vi.fn(),
  written: vi.fn(),
}));

vi.mock("./order-action-helpers", () => ({
  loadOwnOrder: h.loadOwnOrder,
  failWithIncident: h.failWithIncident,
}));
vi.mock("@/lib/arrival-method", () => ({
  readArrivalMethods: h.readArrivalMethods,
}));
vi.mock("@/lib/audit", () => ({
  recordAudit: h.recordAudit,
  recordOrderStatusEvent: h.recordOrderStatusEvent,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: async () => ({
    from: () => ({
      update: (patch: unknown) => {
        h.update(patch);
        const chain = {
          eq: (...args: unknown[]) => {
            h.filters("eq", ...args);
            return chain;
          },
          in: (...args: unknown[]) => {
            h.filters("in", ...args);
            return chain;
          },
          select: async () => h.written(),
        };
        return chain;
      },
    }),
  }),
}));

import { checkInCustomer } from "./arrival-actions";

const ID = "00000000-0000-4000-8000-000000000009";
const ORDER = {
  id: ID,
  booth_id: "b1",
  status: "pending",
  payment_status: "not_required",
};
const supabase = {
  from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => h.booth() }) }),
  }),
};

function own(order: object | null) {
  return { supabase, order, userId: "v1" };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.loadOwnOrder.mockReset().mockResolvedValue(own(ORDER));
  h.booth.mockReturnValue({
    data: { requires_arrival_confirm: true, print_enabled: false },
  });
  h.readArrivalMethods.mockResolvedValue({ b1: "qr_scan" });
  h.written.mockReturnValue({ data: [{ id: ID }], error: null });
});

describe("checkInCustomer", () => {
  it("starts the order and stamps the arrival, guarded in the write", async () => {
    await expect(checkInCustomer(ID)).resolves.toEqual({
      success: true,
      status: "preparing",
    });
    expect(h.update).toHaveBeenCalledWith({
      status: "preparing",
      arrived_at: expect.any(String),
    });
    expect(h.filters).toHaveBeenCalledWith("eq", "status", "pending");
    expect(h.filters).toHaveBeenCalledWith("in", "payment_status", [
      "confirmed",
      "not_required",
    ]);
    expect(h.recordOrderStatusEvent).toHaveBeenCalledWith({
      order_id: ID,
      from_status: "pending",
      to_status: "preparing",
      actor: "v1",
    });
    expect(h.recordAudit).toHaveBeenCalled();
  });

  it("stops at confirmed on a print booth, so Start prints it", async () => {
    h.booth.mockReturnValue({
      data: { requires_arrival_confirm: true, print_enabled: true },
    });
    await expect(checkInCustomer(ID)).resolves.toEqual({
      success: true,
      status: "confirmed",
    });
  });

  it.each([
    ["a tap booth", { b1: "tap" }, true],
    ["a missing column", {}, true],
    ["a method that could not be read", null, true],
    ["a booth that does not hold prep", { b1: "qr_scan" }, false],
  ])("refuses %s", async (_name, methods, holds) => {
    h.readArrivalMethods.mockResolvedValue(methods);
    h.booth.mockReturnValue({
      data: { requires_arrival_confirm: holds, print_enabled: false },
    });
    const res = await checkInCustomer(ID);
    expect(res.success).toBe(false);
    expect(h.update).not.toHaveBeenCalled();
  });

  it("refuses another vendor's order", async () => {
    h.loadOwnOrder.mockResolvedValue(own(null));
    await expect(checkInCustomer(ID)).resolves.toEqual({
      success: false,
      error: "Order not found",
    });
    expect(h.update).not.toHaveBeenCalled();
  });

  it("rejects an id that is not one", async () => {
    await expect(checkInCustomer("nope")).resolves.toEqual({
      success: false,
      error: "Invalid order",
    });
    expect(h.loadOwnOrder).not.toHaveBeenCalled();
  });

  it.each(["pending", "claimed"])(
    "names the payment when it is %s",
    async (payment_status) => {
      h.written.mockReturnValue({ data: [], error: null });
      h.loadOwnOrder.mockResolvedValue(own({ ...ORDER, payment_status }));
      await expect(checkInCustomer(ID)).resolves.toEqual({
        success: false,
        error: "Check the payment first, then check the customer in.",
      });
      expect(h.recordAudit).not.toHaveBeenCalled();
    },
  );

  it("succeeds when the customer's scan got there first", async () => {
    h.written.mockReturnValue({ data: [], error: null });
    h.loadOwnOrder
      .mockResolvedValueOnce(own(ORDER))
      .mockResolvedValueOnce(own({ ...ORDER, status: "preparing" }));
    await expect(checkInCustomer(ID)).resolves.toEqual({
      success: true,
      status: "preparing",
    });
    expect(h.recordOrderStatusEvent).not.toHaveBeenCalled();
  });

  it("asks for a refresh when the order was cancelled meanwhile", async () => {
    h.written.mockReturnValue({ data: [], error: null });
    h.loadOwnOrder
      .mockResolvedValueOnce(own(ORDER))
      .mockResolvedValueOnce(own({ ...ORDER, status: "cancelled" }));
    await expect(checkInCustomer(ID)).resolves.toEqual({
      success: false,
      error: "Order changed. Please refresh.",
    });
  });

  it("reports a failed write", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    h.written.mockReturnValue({ data: null, error: { message: "boom" } });
    const res = await checkInCustomer(ID);
    expect(res.success).toBe(false);
    expect(h.failWithIncident).toHaveBeenCalled();
  });
});
