// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ order: async () => ({ data: [] }) }),
      }),
    }),
  }),
}));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  requireEntitledVendor: async () => ({
    vendor: { id: "v1" },
    entitlement: { maxBooths: 1 },
  }),
}));
vi.mock("./booth-list", () => ({ BoothList: () => null }));

import BoothsPage from "./page";

describe("BoothsPage with no booths", () => {
  it("shows the empty state beside the New booth button", async () => {
    render(await BoothsPage());
    expect(screen.getByText("No booths yet")).toBeInTheDocument();
    expect(
      screen.getByText("Create your first booth to start taking orders."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /new booth/i }),
    ).toBeInTheDocument();
  });
});
