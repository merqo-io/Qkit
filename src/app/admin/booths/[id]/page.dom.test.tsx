// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { gate, fixtures, from, profile, names } = vi.hoisted(() => ({
  gate: vi.fn(),
  fixtures: {} as Record<string, unknown>,
  from: vi.fn(),
  profile: vi.fn(),
  names: vi.fn(),
}));
vi.mock("@/lib/admin/access", () => ({ requireAdmin: gate }));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ from }),
  createServiceClient: async () => ({}),
}));
vi.mock("@/lib/merqo/vendor-profile", () => ({
  getOrCreateVendorProfile: profile,
}));
vi.mock("@/lib/admin/vendor-names", () => ({
  vendorStallNames: names,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
import BoothPage from "./page";

const BOOTH_ID = "3f1c9a52-7b8e-4d6a-9c1e-2a5b6d7e8f90";
const VENDOR_ID = "7a1c9a52-7b8e-4d6a-9c1e-2a5b6d7e8f91";

const baseBooth = {
  id: BOOTH_ID,
  vendor_id: VENDOR_ID,
  name: "Kopi Cart",
  short_code: "abc123",
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
  hours: null,
  menu_items: [{ id: "i1", available: true }],
  payment: null,
  paykit_booking_id: null,
  print_enabled: false,
  pickup_scan_enabled: false,
  walkup_default: false,
  requires_arrival_confirm: false,
  daily_cup_cap: null,
  max_items_per_order: null,
};

const renderPage = (id = BOOTH_ID) =>
  BoothPage({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  gate.mockResolvedValue({ user: { id: "admin" } });
  profile.mockResolvedValue({ stall_name: "Created on view" });
  names.mockResolvedValue(new Map([[VENDOR_ID, "Coffee stall"]]));
  for (const key of Object.keys(fixtures)) delete fixtures[key];
  fixtures.booths = baseBooth;
  fixtures.siblings = [
    { id: BOOTH_ID, created_at: "2026-01-01T00:00:00Z", is_active: true },
  ];
  fixtures.vendors = { board_settings: { ready_auto_clear_min: null } };
  from.mockImplementation((table: string) => {
    let selected = "";
    const chain = {
      select: (cols: string) => {
        selected = cols;
        return chain;
      },
      eq: () => chain,
      gte: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({
        data: table === "booths" ? fixtures.booths : (fixtures[table] ?? null),
        error: null,
      }),
      then: <T,>(
        resolve: (v: { data: unknown; count: number; error: null }) => T,
      ) =>
        Promise.resolve({
          data: table === "booths" ? fixtures.siblings : [],
          count: selected === "id" ? 2 : 0,
          error: null,
        }).then(resolve),
    };
    return chain;
  });
});

describe("admin booth inspector", () => {
  it("reads the stall name without creating a profile", async () => {
    render(await renderPage());
    expect(names).toHaveBeenCalledWith(expect.anything(), [VENDOR_ID]);
    expect(profile).not.toHaveBeenCalled();
    expect(screen.getAllByText(/Coffee stall/).length).toBeGreaterThan(0);
  });

  it("404s a non-uuid id without querying", async () => {
    await expect(renderPage("nope")).rejects.toThrow("NOT_FOUND");
    expect(from).not.toHaveBeenCalled();
  });

  it("gates access before reading anything (non-admins get the 404 from requireAdmin)", async () => {
    gate.mockRejectedValue(new Error("NOT_FOUND"));
    await expect(renderPage()).rejects.toThrow("NOT_FOUND");
    expect(from).not.toHaveBeenCalled();
  });

  it("404s an unknown booth id", async () => {
    fixtures.booths = null;
    await expect(renderPage()).rejects.toThrow("NOT_FOUND");
    expect(profile).not.toHaveBeenCalled();
  });

  it("renders every section for a healthy booth", async () => {
    render(await renderPage());
    expect(
      screen.getByRole("heading", { name: "Kopi Cart" }),
    ).toBeInTheDocument();
    expect(screen.getByText("No config problems found.")).toBeInTheDocument();
    for (const title of [
      "Identity",
      "Hours",
      "Menu",
      "Payment",
      "Ordering mode",
      "Board settings (vendor-wide)",
      "Printing",
      "Telegram",
      "Entitlements",
      "Activity",
    ]) {
      expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    }
    expect(screen.getByText("/o/abc123")).toBeInTheDocument();
    for (const link of screen.getAllByRole("link", { name: "Coffee stall" })) {
      expect(link).toHaveAttribute("href", `/admin/vendors/${VENDOR_ID}`);
    }
  });

  it("shows warnings at the top for a misconfigured booth", async () => {
    fixtures.booths = {
      ...baseBooth,
      print_enabled: true,
      menu_items: [],
    };
    render(await renderPage());
    expect(
      screen.getByText(/does not include counter ops/, { exact: false }),
    ).toBeInTheDocument();
    expect(screen.getByText(/menu has no items/)).toBeInTheDocument();
    expect(
      screen.queryByText("No config problems found."),
    ).not.toBeInTheDocument();
  });
});
