import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  loadEntitlement: vi.fn(),
  vendorPaymentSetup: vi.fn(),
  maybeSingle: vi.fn(),
  update: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  loadEntitlement: h.loadEntitlement,
}));
vi.mock("@/lib/paykit/payment-setup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/paykit/payment-setup")>()),
  vendorPaymentSetup: h.vendorPaymentSetup,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () =>
    Promise.resolve({
      from: () => ({
        update: (row: unknown) => {
          h.update(row);
          return {
            eq: () => ({
              select: () => ({ maybeSingle: h.maybeSingle }),
            }),
          };
        },
      }),
    }),
}));

import { turnOnBoothPayment } from "./turn-on-booth-payment";

const BOOTH_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  h.loadEntitlement.mockResolvedValue({ user: { id: "v1" } });
  h.maybeSingle.mockResolvedValue({ data: { id: BOOTH_ID }, error: null });
});

describe("turnOnBoothPayment", () => {
  it("rejects an invalid booth id without any DB calls", async () => {
    const res = await turnOnBoothPayment("not-a-uuid");
    expect(res).toEqual({ success: false, error: "Invalid booth" });
    expect(h.update).not.toHaveBeenCalled();
  });

  it("rejects an unauthenticated caller", async () => {
    h.loadEntitlement.mockResolvedValue({ user: null });
    const res = await turnOnBoothPayment(BOOTH_ID);
    expect(res).toEqual({ success: false, error: "Not authenticated" });
  });

  it("stores the kind paykit holds for the vendor", async () => {
    h.vendorPaymentSetup.mockResolvedValue({ state: "paynow", name: "Cart" });
    const res = await turnOnBoothPayment(BOOTH_ID);
    expect(res).toEqual({ success: true });
    expect(h.update).toHaveBeenCalledWith({ payment: { kind: "paynow" } });
  });

  it("refuses when paykit has nothing on file", async () => {
    h.vendorPaymentSetup.mockResolvedValue({ state: "none" });
    const res = await turnOnBoothPayment(BOOTH_ID);
    expect(res.success).toBe(false);
    expect(h.update).not.toHaveBeenCalled();
  });

  it("refuses when paykit cannot be reached", async () => {
    h.vendorPaymentSetup.mockResolvedValue({ state: "unreachable" });
    const res = await turnOnBoothPayment(BOOTH_ID);
    expect(res.success).toBe(false);
    expect(h.update).not.toHaveBeenCalled();
  });

  it("fails when the booth is not the vendor's", async () => {
    h.vendorPaymentSetup.mockResolvedValue({ state: "paynow", name: "" });
    h.maybeSingle.mockResolvedValue({ data: null, error: null });
    const res = await turnOnBoothPayment(BOOTH_ID);
    expect(res).toEqual({ success: false, error: "Could not update booth" });
  });
});
