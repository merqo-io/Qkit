// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { gate, fetchDetail, notFound } = vi.hoisted(() => ({
  gate: vi.fn(),
  fetchDetail: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  requireEntitledVendor: gate,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({}),
}));
vi.mock("@/lib/own-booth-numbering", () => ({
  numberingStateForOwnBooths: async () => ({ baselines: {}, starts: {} }),
}));
vi.mock("@/lib/vendor-orders/order-detail", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/lib/vendor-orders/order-detail")
  >()),
  fetchOrderDetail: fetchDetail,
}));
import OrderDetailPage from "./page";
import { ENTITLEMENTS } from "@/lib/plan.fixtures";

const ID = "00000000-0000-4000-8000-000000000000";

beforeEach(() => {
  vi.clearAllMocks();
  gate.mockResolvedValue({
    vendor: { id: "v", board_settings: { daily_order_number_reset: false } },
    entitlement: ENTITLEMENTS.free,
  });
});

describe("OrderDetailPage", () => {
  it("404s on an invalid id without reading", async () => {
    await expect(
      OrderDetailPage({ params: Promise.resolve({ orderId: "nope" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(fetchDetail).not.toHaveBeenCalled();
  });

  it("404s when the order is hidden or missing", async () => {
    fetchDetail.mockResolvedValue({ kind: "not_found" });
    await expect(
      OrderDetailPage({ params: Promise.resolve({ orderId: ID }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("passes a window start for free plans and none for full history", async () => {
    fetchDetail.mockResolvedValue({ kind: "not_found" });
    await OrderDetailPage({ params: Promise.resolve({ orderId: ID }) }).catch(
      () => undefined,
    );
    expect(fetchDetail.mock.calls[0][2]).toEqual(expect.any(String));

    gate.mockResolvedValue({
      vendor: { id: "v", board_settings: { daily_order_number_reset: false } },
      entitlement: ENTITLEMENTS.qkit,
    });
    await OrderDetailPage({ params: Promise.resolve({ orderId: ID }) }).catch(
      () => undefined,
    );
    expect(fetchDetail.mock.calls[1][2]).toBeNull();
  });

  it("renders a load error message", async () => {
    fetchDetail.mockResolvedValue({ kind: "error" });
    render(await OrderDetailPage({ params: Promise.resolve({ orderId: ID }) }));
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});
