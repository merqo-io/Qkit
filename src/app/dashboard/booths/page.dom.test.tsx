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
vi.mock("@merqo/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@merqo/ui")>()),
  EmptyState: ({
    title,
    description,
  }: {
    title: string;
    description: string;
  }) => (
    <div data-testid="empty-state">
      <p>{title}</p>
      <p>{description}</p>
    </div>
  ),
}));

import BoothsPage from "./page";

describe("BoothsPage with no booths", () => {
  it("shows the empty state beside the New booth button", async () => {
    render(await BoothsPage());
    const empty = screen.getByTestId("empty-state");
    expect(empty).toHaveTextContent("No booths yet");
    expect(empty).toHaveTextContent(
      "Create your first booth to start taking orders.",
    );
    expect(
      screen.getByRole("link", { name: /new booth/i }),
    ).toBeInTheDocument();
  });
});
