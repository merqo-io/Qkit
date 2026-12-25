// @vitest-environment jsdom
// Render the layout to catch duplicate landmarks outside the shared nav.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { ENTITLEMENTS } from "@/lib/plan.fixtures";
import DashboardLayout from "./layout";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/dashboard",
  redirect: vi.fn(),
}));
const readBooths = vi.hoisted(() =>
  vi.fn(
    async (): Promise<unknown> => ({
      data: [{ id: "b1", name: "Kopi Corner" }],
      error: null,
    }),
  ),
);
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(async () => ({
    auth: { signOut: vi.fn() },
    from: () => ({
      select: () => ({ eq: () => ({ order: readBooths }) }),
    }),
  })),
}));
// The alert listener's own behaviour is covered by
// new-order-alerts-provider.dom.test.tsx.
vi.mock("./new-order-alerts-provider", () => ({
  NewOrderAlertsProvider: ({
    booths,
    children,
  }: {
    booths: { id: string }[];
    children: React.ReactNode;
  }) => {
    providedBooths(booths);
    return children;
  },
}));
const providedBooths = vi.hoisted(() => vi.fn());
const entitlementMock = vi.hoisted(() => ({
  vendorName: "Kopi Corner",
}));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  loadEntitlement: vi.fn(async () => ({
    user: {
      id: "v1",
      email: "ann@example.com",
      user_metadata: { full_name: "Ann Lee" },
    },
    vendor: {
      id: "v1",
      name: entitlementMock.vendorName,
      tours_seen: { orders: "2026-01-01T00:00:00Z" },
    },
    entitlement: ENTITLEMENTS.free,
  })),
}));
vi.mock("@/lib/admin/access", () => ({
  isAdmin: vi.fn(async () => false),
}));
// The legal-acceptance gate has its own suite (legal-gate.test.ts); stubbed
// here so this test stays focused on layout.tsx's header composition and
// doesn't reach for a real service-role client.
vi.mock("@/lib/legal-gate", () => ({
  requireCurrentLegalAcceptance: vi.fn(async () => {}),
}));
// The onboarding tour's own auto-run/driver.js behavior is covered by
// dashboard-tour.dom.test.tsx; stubbed here so this test stays focused on
// layout.tsx's header composition.
vi.mock("@/components/tour/dashboard-tour", () => ({
  DashboardTour: () => null,
}));

// Decorations follow the calendar, so the clock is pinned: ORDINARY_DAY by
// default, CHRISTMAS_DAY where a run is wanted.
const ORDINARY_DAY = new Date("2027-04-15T04:00:00Z");
const CHRISTMAS_DAY = new Date("2026-12-10T04:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(ORDINARY_DAY);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("DashboardLayout", () => {
  it("renders exactly one <header> landmark (@merqo/ui's DashboardNav owns it — layout.tsx must not wrap it in its own)", async () => {
    const jsx = await DashboardLayout({ children: <div>page content</div> });
    const { container } = render(jsx);

    expect(container.querySelectorAll("header")).toHaveLength(1);
  });

  // jsdom verifies the sticky header wrapper, not browser scrolling.
  it("wraps the header in a display:contents div, not a plain div, so sticky positioning has room to work", async () => {
    const jsx = await DashboardLayout({ children: <div>page content</div> });
    const { container } = render(jsx);

    const header = container.querySelector("header");
    expect(header?.parentElement).toHaveClass("contents", "print:hidden");
  });

  it("ends with the family footer, without a sign-in link, hidden when printing", async () => {
    const jsx = await DashboardLayout({ children: <div>page content</div> });
    const { container } = render(jsx);

    const footer = container.querySelector("footer");
    expect(footer?.parentElement).toHaveClass("contents", "print:hidden");
    expect(footer).toHaveTextContent("© 2026 merqo");
    expect(footer).not.toHaveTextContent("Vendor sign in");
  });

  it("gives the alert listener the vendor's own booths", async () => {
    const jsx = await DashboardLayout({ children: <div>page content</div> });
    render(jsx);

    expect(providedBooths).toHaveBeenCalledWith([
      { id: "b1", name: "Kopi Corner" },
    ]);
  });

  it("reads the booths again when the first read fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    providedBooths.mockClear();
    readBooths.mockResolvedValueOnce({
      data: null,
      error: { message: "down" },
    });
    const jsx = await DashboardLayout({ children: <div>page content</div> });
    render(jsx);

    expect(providedBooths).toHaveBeenCalledWith([
      { id: "b1", name: "Kopi Corner" },
    ]);
    expect(log).toHaveBeenCalledWith(
      "dashboard layout booths read failed",
      "down",
    );
    log.mockRestore();
  });

  it("labels the account menu with the stall name", async () => {
    entitlementMock.vendorName = "Kopi Corner";
    const jsx = await DashboardLayout({ children: <div>page content</div> });
    const { container } = render(jsx);

    expect(container).toHaveTextContent("Kopi Corner");
  });

  it("falls back to the shared account label chain when the stall name is empty", async () => {
    entitlementMock.vendorName = "  ";
    const jsx = await DashboardLayout({ children: <div>page content</div> });
    const { container } = render(jsx);

    expect(container).toHaveTextContent("Ann Lee");
    expect(container).not.toHaveTextContent("Your booth");
    entitlementMock.vendorName = "Kopi Corner";
  });
});

describe("DashboardLayout festive decorations", () => {
  // jsdom has no matchMedia, which the festive strip reads to size itself.
  beforeEach(() => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: false })),
    );
    vi.setSystemTime(CHRISTMAS_DAY);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const page = () => DashboardLayout({ children: <div>page content</div> });

  it("puts the strip between the nav and main, and the pattern last in main", async () => {
    const { container } = render(await page());

    const main = container.querySelector("main")!;
    expect(main.previousElementSibling).toHaveAttribute(
      "data-festive",
      "strip",
    );
    expect(main.lastElementChild).toHaveAttribute("data-festive", "backdrop");
    expect(main).toHaveClass("flex", "flex-col", "w-full", "print:block");
  });

  it("hangs the ornament beside the wordmark, outside the link's hover fade", async () => {
    const { container } = render(await page());

    const motif = container.querySelector("header .festive-beside")!;
    expect(motif).not.toBeNull();
    expect(motif.closest("a")).toBeNull();
  });

  it("includes the decorations in the server HTML", async () => {
    const html = renderToString(await page());

    expect(html).toContain('data-festive="strip"');
    expect(html).toContain('data-festive="backdrop"');
    expect(html).toContain("festive-beside");
  });

  it("renders nothing festive outside a run", async () => {
    vi.setSystemTime(ORDINARY_DAY);
    const { container } = render(await page());

    expect(
      container.querySelector("[data-festive], .festive-beside"),
    ).toBeNull();
    expect(container.querySelector("main")!.childElementCount).toBe(1);
  });
});
