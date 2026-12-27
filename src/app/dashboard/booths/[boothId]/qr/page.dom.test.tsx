// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ENTITLEMENTS } from "@/lib/plan.fixtures";
import BoothQrPage from "./page";

const h = vi.hoisted(() => ({ booths: vi.fn(), methods: vi.fn() }));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  requireEntitledVendor: async () => ({
    vendor: { id: "vendor-a" },
    entitlement: ENTITLEMENTS.free,
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    from: () => ({ select: async () => h.booths() }),
  }),
}));
vi.mock("@/lib/arrival-method", () => ({ readArrivalMethods: h.methods }));
vi.mock("@/lib/request-origin", () => ({ requestOrigin: async () => null }));
vi.mock("@/lib/paykit/payment-setup", () => ({ vendorPaymentSetup: vi.fn() }));
vi.mock("./booth-has-order", () => ({ boothHasOrder: async () => false }));
vi.mock("./go-live-card", () => ({
  GoLiveCard: () => null,
  PaymentRow: () => null,
}));
vi.mock("./booth-qr-poster", () => ({
  BoothQrPoster: ({ arrivalPoster }: { arrivalPoster: boolean }) => (
    <p>arrival poster: {String(arrivalPoster)}</p>
  ),
}));

async function renderPage(holds: boolean) {
  h.booths.mockReturnValue({
    data: [
      {
        id: "booth-a",
        name: "Cart",
        is_active: true,
        short_code: "abc",
        created_at: "2026-07-04T00:00:00Z",
        menu_items: [],
        payment: null,
        requires_arrival_confirm: holds,
      },
    ],
  });
  render(
    await BoothQrPage({ params: Promise.resolve({ boothId: "booth-a" }) }),
  );
}

beforeEach(() => h.methods.mockReset());

describe("BoothQrPage arrival poster", () => {
  it.each([
    ["a scan booth", { "booth-a": "qr_scan" }, true, true],
    ["a tap booth", { "booth-a": "tap" }, true, false],
    ["a missing column", {}, true, false],
    ["a failed read", null, true, false],
    ["a booth that does not hold prep", { "booth-a": "qr_scan" }, false, false],
  ])("is offered correctly for %s", async (_name, methods, holds, offered) => {
    h.methods.mockResolvedValue(methods);
    await renderPage(holds);
    expect(screen.getByText(`arrival poster: ${offered}`)).toBeInTheDocument();
  });
});
