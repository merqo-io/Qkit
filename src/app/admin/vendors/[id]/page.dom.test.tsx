// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { gate, fixtures, from, predicates, profile, resolve } = vi.hoisted(
  () => ({
    gate: vi.fn(),
    fixtures: {} as Record<string, unknown>,
    from: vi.fn(),
    predicates: vi.fn(),
    profile: vi.fn(),
    resolve: vi.fn(),
  }),
);
vi.mock("@/lib/admin/access", () => ({ requireAdmin: gate }));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ from }),
  createServiceClient: async () => ({ schema: () => ({ from }) }),
}));
vi.mock("@/lib/merqo/vendor-profile", () => ({
  getOrCreateVendorProfile: profile,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("../../resolve-message-button", () => ({
  ResolveMessageButton: (props: unknown) => {
    resolve(props);
    return null;
  },
}));
vi.mock("./showcase-toggle", () => ({
  ShowcaseToggle: ({ initial }: { initial: boolean }) => (
    <span data-testid="showcase">{String(initial)}</span>
  ),
}));
import VendorPage from "./page";

const VENDOR_ID = "3f1c9a52-7b8e-4d6a-9c1e-2a5b6d7e8f90";

const renderPage = () =>
  VendorPage({ params: Promise.resolve({ id: VENDOR_ID }) });
const created_at = "2026-01-01T00:00:00Z";
beforeEach(() => {
  vi.clearAllMocks();
  gate.mockResolvedValue({ id: "admin" });
  profile.mockResolvedValue({ stall_name: "Coffee stall" });
  for (const key of Object.keys(fixtures)) delete fixtures[key];
  fixtures.vendors = { id: VENDOR_ID, created_at, showcase_on_landing: true };
  from.mockImplementation((table: string) => {
    const result = {
      data:
        fixtures[table] ??
        (table === "vendors" || table === "vendor_entitlements" ? null : []),
      error: null,
    };
    const chain = {
      select: () => chain,
      order: () => chain,
      range: (from: number, to: number) =>
        Promise.resolve({
          ...result,
          data: Array.isArray(result.data)
            ? result.data.slice(from, to + 1)
            : result.data,
        }),
      eq: (column: string, value: unknown) => {
        predicates(table, column, value);
        return chain;
      },
      in: (column: string, value: unknown) => {
        predicates(table, column, value);
        return chain;
      },
      maybeSingle: async () => result,
      then: <T,>(resolveResult: (value: typeof result) => T) =>
        Promise.resolve(result).then(resolveResult),
    };
    return chain;
  });
});

describe("admin vendor detail", () => {
  it("returns not found for a non-uuid id without querying", async () => {
    await expect(
      VendorPage({ params: Promise.resolve({ id: "not-a-uuid" }) }),
    ).rejects.toThrow("NOT_FOUND");
    expect(from).not.toHaveBeenCalled();
  });

  it("gates access before reading vendor data", async () => {
    gate.mockRejectedValue(new Error("Denied"));
    await expect(renderPage()).rejects.toThrow("Denied");
    expect(from).not.toHaveBeenCalled();
  });
  it("returns not found without creating a profile for an unknown vendor", async () => {
    fixtures.vendors = null;
    await expect(renderPage()).rejects.toThrow("NOT_FOUND");
    expect(profile).not.toHaveBeenCalled();
  });
  it("links to the vendor's activity with a touch-sized target", async () => {
    render(await renderPage());
    const link = screen.getByRole("link", { name: "Activity" });
    expect(link).toHaveAttribute("href", `/admin/activity?vendor=${VENDOR_ID}`);
    expect(link).toHaveClass("min-h-11");
  });

  it("renders a new vendor without fetching unrelated orders", async () => {
    render(await renderPage());
    expect(
      screen.getByRole("heading", { name: "Coffee stall" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("No messages from this vendor."),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Free").length).toBeGreaterThan(0);
    expect(screen.getByTestId("showcase")).toHaveTextContent("true");
    expect(from).not.toHaveBeenCalledWith("orders");
    expect(predicates).toHaveBeenCalledWith("vendors", "id", VENDOR_ID);
    expect(predicates).toHaveBeenCalledWith("booths", "vendor_id", VENDOR_ID);
    expect(predicates).toHaveBeenCalledWith(
      "vendor_entitlements",
      "vendor_id",
      VENDOR_ID,
    );
    expect(predicates).toHaveBeenCalledWith(
      "support_messages",
      "user_id",
      VENDOR_ID,
    );
    expect(predicates).toHaveBeenCalledWith(
      "support_messages",
      "kit_slug",
      "qkit",
    );
  });
  it("excludes cancelled revenue and scopes orders to the vendor's booths", async () => {
    fixtures.vendor_entitlements = {
      tier: "qkit",
      founder: true,
      stats_window: "90d",
      event_pass_starts_at: null,
      event_pass_ends_at: null,
      valid_until: null,
    };
    fixtures.booths = [
      { id: "b", is_active: false, created_at: "2026-02-02T00:00:00Z" },
      { id: "a", is_active: true, created_at },
      { id: "c", is_active: true, created_at: "2026-03-03T00:00:00Z" },
    ];
    fixtures.orders = [
      {
        booth_id: "a",
        status: "completed",
        total_cents: 100,
        created_at: "2026-03-03T00:00:00Z",
      },
      { booth_id: "b", status: "completed", total_cents: 200, created_at },
      {
        booth_id: "c",
        status: "completed",
        total_cents: 300,
        created_at: new Date().toISOString(),
      },
      { booth_id: "a", status: "cancelled", total_cents: 9000, created_at },
    ];
    render(await renderPage());
    expect(screen.getByText("S$6.00")).toBeInTheDocument();
    expect(screen.getByText("2/3")).toBeInTheDocument();
    expect(screen.getByText("0d ago")).toBeInTheDocument();
    expect(screen.getByText("Pro (founder)")).toBeInTheDocument();
    expect(predicates).toHaveBeenCalledWith("orders", "booth_id", [
      "b",
      "a",
      "c",
    ]);
  });
  it("shows active passes and resolves only open messages", async () => {
    const expires_at = new Date(Date.now() + 36 * 3600000).toISOString();
    fixtures.vendor_entitlements = {
      tier: "free",
      founder: false,
      stats_window: "24h",
      event_pass_starts_at: created_at,
      event_pass_ends_at: expires_at,
      valid_until: null,
    };
    fixtures.support_messages = [
      {
        id: "open",
        category: "payment",
        status: "open",
        body: "Payment help",
        created_at,
      },
      {
        id: "closed",
        category: "custom",
        status: "resolved",
        body: "Old request",
        created_at,
      },
    ];
    render(await renderPage());
    expect(screen.getByText(/Free · pass 36h/)).toBeInTheDocument();
    expect(screen.getByText("Payment")).toBeInTheDocument();
    expect(screen.getByText("custom")).toBeInTheDocument();
    expect(screen.getByText("Resolved")).toBeInTheDocument();
    expect(resolve).toHaveBeenCalledExactlyOnceWith({ id: "open" });
  });
  it("links booths to the inspector with check badges and recent orders to the order page", async () => {
    fixtures.booths = [
      {
        id: "b1",
        name: "Kopi Cart",
        is_active: true,
        created_at,
        menu_items: [],
        print_enabled: true,
      },
    ];
    fixtures.orders = [
      {
        id: "o1",
        order_number: "12",
        booth_id: "b1",
        status: "ready",
        total_cents: 450,
        created_at: "2026-01-01T12:55:00Z",
      },
    ];
    render(await renderPage());
    expect(screen.getByText(/01 Jan, 20:55:00 SGT/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Kopi Cart" })).toHaveAttribute(
      "href",
      "/admin/booths/b1",
    );
    expect(screen.getByLabelText("1 config errors")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /#12/ })).toHaveAttribute(
      "href",
      "/admin/orders/o1",
    );
  });
  it("handles a booth with no available orders and resolved-only support", async () => {
    fixtures.booths = [{ id: "a", is_active: false, created_at }];
    fixtures.support_messages = [
      {
        id: "closed",
        category: "other",
        status: "resolved",
        body: "Done",
        created_at,
      },
    ];
    render(await renderPage());
    expect(screen.getByText("S$0.00")).toBeInTheDocument();
    expect(resolve).not.toHaveBeenCalled();
  });
});

it("uses the authorized service path when lazily provisioning vendor names", async () => {
  await renderPage();
  expect(profile).toHaveBeenCalledWith(
    expect.objectContaining({ schema: expect.any(Function) }),
    VENDOR_ID,
    null,
  );
});
