// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(),
  usePathname: () => "/dashboard/help",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({}),
}));
vi.mock("@/lib/help/feedback-queries", () => ({
  loadMyHelpVote: async () => ({ available: false, vote: null }),
}));
vi.mock("./help/feedback-actions", () => ({ submitHelpFeedback: vi.fn() }));
vi.mock("./booths/actions", () => ({
  saveMenuItems: vi.fn(),
  saveMenuCategories: vi.fn(),
}));
vi.mock("./booths/seed-sample-menu", () => ({ seedSampleMenu: vi.fn() }));
vi.mock("./booths/menu-editor", () => ({ MenuEditor: () => null }));

import { MenuManager } from "./booths/menu-manager";
import DiscountsLoading from "./discounts/loading";
import HelpArticlePage from "./help/[slug]/page";
import HelpIndexPage from "./help/page";

// The pages space their children with `space-y-*`, whose zero-specificity
// margin any margin-bottom class on the header overrides, so the header's own
// class is the gap the vendor sees. jsdom loads no CSS to measure it with.
function headerClasses(title: string) {
  const heading = screen.getByRole("heading", { level: 1, name: title });
  return heading.closest('[class*="mb-"]')?.classList;
}

describe("gap under dashboard page headings", () => {
  it("keeps the shared default on the Menu page", () => {
    render(
      <MenuManager
        vendorId="v1"
        boothId="00000000-0000-4000-8000-000000000001"
        boothName="Kopitiam Cart"
        menuRevision={1}
        entitlement={{
          tier: "free",
          maxBooths: 1,
          maxMenuItems: 6,
          maxOptionGroupsPerItem: 3,
          autoCloseHours: false,
          stockCaps: false,
          statsRanges: ["24h"],
          founder: false,
          eventPass: null,
          counterOps: false,
          cardThemes: false,
          discountCodes: false,
          statsSince: null,
        }}
        initialItems={[]}
      />,
    );
    expect(headerClasses("Menu")).toContain("mb-7");
  });

  it("keeps the shared default on a help article", async () => {
    render(
      await HelpArticlePage({
        params: Promise.resolve({ slug: "payments" }),
      }),
    );
    expect(headerClasses("Payments")).toContain("mb-7");
  });

  it("keeps a smaller gap under the help index heading", () => {
    render(<HelpIndexPage />);
    expect(headerClasses("User guide")).toContain("mb-4");
  });

  it("gives the discounts skeleton the same gap as the loaded page", () => {
    const { container } = render(<DiscountsLoading />);
    const skeleton = container.querySelector('[aria-hidden="true"] > div');
    expect(skeleton).toHaveClass("mb-8");
  });
});
