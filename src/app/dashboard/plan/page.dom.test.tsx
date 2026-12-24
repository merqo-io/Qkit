// @vitest-environment jsdom
// Render the page with a mocked entitlement read and plan catalog.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { ENTITLEMENTS } from "@/lib/plan.fixtures";
import type { Entitlement, Tier } from "@/lib/plan";
import type { PlanCatalog } from "@merqo/ui";
import PlanPage from "./page";

const { requireEntitledVendor, fetchPlanCatalog } = vi.hoisted(() => ({
  requireEntitledVendor: vi.fn(),
  fetchPlanCatalog: vi.fn(),
}));

vi.mock("@/lib/supabase/get-entitlement", () => ({ requireEntitledVendor }));
vi.mock("@merqo/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@merqo/ui")>()),
  fetchPlanCatalog,
}));

const CATALOG: PlanCatalog = {
  plans: [
    {
      slug: "qkit",
      kind: "kit",
      name: "Pro",
      monthly_cents: 1990,
      annual_cents: 19900,
      kits: ["qkit", "printkit", "paykit"],
    },
  ],
  event_pass: { price_cents: 1400, days: 3 },
};

function entitlement(tier: Tier, over: Partial<Entitlement> = {}) {
  return { entitlement: { ...ENTITLEMENTS[tier], ...over } };
}

beforeEach(() => {
  requireEntitledVendor.mockReset();
  fetchPlanCatalog.mockReset().mockResolvedValue(CATALOG);
});

describe("PlanPage", () => {
  it("fetches the catalog from the merqo base url", async () => {
    requireEntitledVendor.mockResolvedValue(entitlement("free"));
    render(await PlanPage());
    expect(fetchPlanCatalog).toHaveBeenCalledWith(
      process.env.MERQO_BASE_URL ?? "https://www.merqo.io",
      expect.anything(),
    );
  });

  it("sends the kit bearer to merqo when the secret is set", async () => {
    vi.stubEnv("MERQO_CUSTOMER_SECRET", "s3cret");
    requireEntitledVendor.mockResolvedValue(entitlement("free"));
    render(await PlanPage());
    expect(fetchPlanCatalog.mock.calls[0][1]).toEqual({
      headers: { Authorization: "Bearer s3cret" },
    });
    vi.unstubAllEnvs();
  });

  it("calls without a header when the secret is missing", async () => {
    vi.stubEnv("MERQO_CUSTOMER_SECRET", "");
    requireEntitledVendor.mockResolvedValue(entitlement("free"));
    render(await PlanPage());
    expect(fetchPlanCatalog.mock.calls[0][1]).toEqual({ headers: {} });
    vi.unstubAllEnvs();
  });

  it("renders the ladder with Pro highlighted and live prices", async () => {
    requireEntitledVendor.mockResolvedValue(entitlement("free"));
    const { container } = render(await PlanPage());

    expect(screen.getByText("S$19.90")).toBeInTheDocument();
    const highlighted = container.querySelector("li[aria-current='true']");
    expect(highlighted).toHaveTextContent("Pro");
    expect(highlighted).toHaveTextContent("Recommended");
    expect(container.textContent).not.toContain("Starter");
  });

  it("shows the 30-day Pro trial notice", async () => {
    requireEntitledVendor.mockResolvedValue(entitlement("free"));
    const { container } = render(await PlanPage());
    expect(screen.getByRole("note")).toHaveTextContent(
      "Try Pro free for 30 days. Free stays free.",
    );
    expect(container.textContent).not.toContain("free during the pilot");
  });

  it("renders the paywall headline, billing toggle, comparison and FAQ", async () => {
    requireEntitledVendor.mockResolvedValue(entitlement("free"));
    render(await PlanPage());

    expect(
      screen.getByText("Run busier events without the queue chaos"),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Monthly" })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Yearly/ })).toBeInTheDocument();
    expect(
      screen.getByRole("table", { name: "Free compared with Pro" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Questions")).toBeInTheDocument();
    expect(
      screen.getByText("Do I need a card for the trial?"),
    ).toBeInTheDocument();
  });

  it("hides a legacy starter plan the catalog may still list", async () => {
    fetchPlanCatalog.mockResolvedValue({
      ...CATALOG,
      plans: [
        {
          slug: "starter",
          kind: "tier",
          name: "Starter",
          monthly_cents: 1490,
          annual_cents: 14900,
          kits: ["qkit"],
        },
        ...CATALOG.plans,
      ],
    });
    requireEntitledVendor.mockResolvedValue(entitlement("free"));
    const { container } = render(await PlanPage());
    expect(container.textContent).not.toContain("Starter");
  });

  it("marks the vendor's current tier on its card", async () => {
    requireEntitledVendor.mockResolvedValue(entitlement("qkit"));
    const { container } = render(await PlanPage());

    const proCard = screen.getByRole("heading", { name: "Pro" }).closest("li");
    expect(proCard).toHaveTextContent("Your current plan");
    expect(container.textContent?.match(/Your current plan/g)).toHaveLength(1);
  });

  it("shows the current plan and a calm line, with no prices, when the catalog is null", async () => {
    fetchPlanCatalog.mockResolvedValue(null);
    requireEntitledVendor.mockResolvedValue(entitlement("qkit"));
    const { container } = render(await PlanPage());

    expect(container.textContent).toContain("You are on the Pro plan");
    expect(container.textContent).toContain("Prices are unavailable");
    expect(container.textContent).not.toMatch(/S?\$\s?\d/);
    expect(container.querySelector("li")).toBeNull();
  });

  it("states the current plan when the catalog has no matching plan for a free vendor", async () => {
    requireEntitledVendor.mockResolvedValue(entitlement("free"));
    const { container } = render(await PlanPage());

    expect(container.textContent).toContain("You are on the Free plan.");
    expect(container.textContent).not.toContain("Your current plan");
    expect(container.querySelectorAll("li")).toHaveLength(1);
  });

  it("states the current plan when catalog slugs do not match the tier", async () => {
    fetchPlanCatalog.mockResolvedValue({
      ...CATALOG,
      plans: CATALOG.plans.map((plan) => ({
        ...plan,
        slug: `other_${plan.slug}`,
      })),
    });
    requireEntitledVendor.mockResolvedValue(entitlement("qkit"));
    const { container } = render(await PlanPage());

    expect(container.textContent).toContain("You are on the Pro plan.");
    expect(container.textContent).not.toContain("Your current plan");
  });

  it("does not repeat the plan line when the current tier is listed", async () => {
    requireEntitledVendor.mockResolvedValue(entitlement("qkit"));
    const { container } = render(await PlanPage());
    expect(container.textContent).not.toContain("You are on the");
  });

  it("falls back when the catalog fetch rejects", async () => {
    fetchPlanCatalog.mockRejectedValue(new Error("boom"));
    requireEntitledVendor.mockResolvedValue(entitlement("qkit"));
    const { container } = render(await PlanPage());

    expect(container.textContent).toContain("You are on the Pro plan");
    expect(container.textContent).toContain("Prices are unavailable");
    expect(container.querySelector("li")).toBeNull();
  });

  it("points to the merqo account for changes", async () => {
    requireEntitledVendor.mockResolvedValue(entitlement("qkit"));
    const { container } = render(await PlanPage());
    expect(container.textContent).toContain("Change plan from your merqo");
    expect(
      screen.getByRole("link", { name: "Change plan from your merqo account" }),
    ).toHaveAttribute(
      "href",
      `${process.env.MERQO_BASE_URL ?? "https://www.merqo.io"}/dashboard`,
    );
  });

  it("describes a scheduled Event Pass without a countdown", async () => {
    requireEntitledVendor.mockResolvedValue(
      entitlement("free", {
        eventPass: {
          startsAt: "2030-01-02T00:00:00Z",
          endsAt: "2030-01-03T00:00:00Z",
          running: false,
        },
      }),
    );
    const { container } = render(await PlanPage());
    expect(container.textContent).toContain("starts 2030-01-02");
  });
});
