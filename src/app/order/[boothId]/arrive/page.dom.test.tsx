// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ArrivePage from "./page";

const h = vi.hoisted(() => ({ booth: vi.fn(), methods: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => h.booth() }) }),
    }),
  }),
}));
vi.mock("@/lib/arrival-method", () => ({ readArrivalMethods: h.methods }));
vi.mock("./arrive-check-in", () => ({
  ArriveCheckIn: ({ method }: { method: string }) => <p>check in: {method}</p>,
}));

const ID = "00000000-0000-4000-8000-000000000001";

async function renderPage() {
  render(await ArrivePage({ params: Promise.resolve({ boothId: ID }) }));
}

beforeEach(() => {
  h.methods.mockReset().mockResolvedValue({ [ID]: "qr_scan" });
});

describe("ArrivePage", () => {
  it("offers the check-in on a booth that holds prep", async () => {
    h.booth.mockReturnValue({
      data: { name: "Cart", requires_arrival_confirm: true },
    });
    await renderPage();
    expect(screen.getByText("check in: qr_scan")).toBeInTheDocument();
  });

  it("is on tap while the column is missing", async () => {
    h.methods.mockResolvedValue({});
    h.booth.mockReturnValue({
      data: { name: "Cart", requires_arrival_confirm: true },
    });
    await renderPage();
    expect(screen.getByText("check in: tap")).toBeInTheDocument();
  });

  it("passes the method on as unknown when the read fails", async () => {
    h.methods.mockResolvedValue(null);
    h.booth.mockReturnValue({
      data: { name: "Cart", requires_arrival_confirm: true },
    });
    await renderPage();
    expect(screen.getByText("check in: unknown")).toBeInTheDocument();
  });

  it("says no check-in is needed on a booth that does not hold prep", async () => {
    h.booth.mockReturnValue({
      data: { name: "Cart", requires_arrival_confirm: false },
    });
    await renderPage();
    expect(screen.getByText(/no check-in is needed/i)).toBeInTheDocument();
  });

  it("handles a booth that does not exist", async () => {
    h.booth.mockReturnValue({ data: null });
    await renderPage();
    expect(screen.getByText("Booth not found")).toBeInTheDocument();
  });
});
