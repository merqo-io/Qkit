// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";

const { gate, list } = vi.hoisted(() => ({ gate: vi.fn(), list: vi.fn() }));
vi.mock("@/lib/admin/access", () => ({ requireAdmin: gate }));
vi.mock("@/lib/admin-vendors", () => ({
  listVendors: list,
  loadFailed: () => null,
  VENDOR_STATUSES: [
    "attention",
    "expiring",
    "stuck",
    "quiet",
    "new",
    "healthy",
  ],
}));
vi.mock("next/link", () => ({
  default: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
}));
vi.mock("next/form", () => ({
  default: ({ action, ...props }: { action: string }) => (
    <form action={action} {...props} />
  ),
}));

import VendorsPage from "./page";

const render_ = async (params: Record<string, string> = {}) =>
  render(await VendorsPage({ searchParams: Promise.resolve(params) }));

const row = {
  id: "a",
  name: "Coffee",
  href: "/admin/vendors/a",
  status: "attention",
  tier: "qkit",
  createdAt: "2026-10-01T00:00:00Z",
  passHoursLeft: 4,
  orders7d: 5,
  lastOrderAt: "2026-10-02T00:00:00Z",
  boothCount: 2,
};
const fleet = {
  total: 41,
  atRisk: 3,
  onPass: 1,
  new7d: 2,
  signupsChange: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  gate.mockResolvedValue({ id: "admin" });
  list.mockResolvedValue({ rows: [row], total: 41, fleet });
});

describe("admin vendor list", () => {
  it("requires admin authority before reading", async () => {
    gate.mockRejectedValue(new Error("Denied"));
    await expect(render_()).rejects.toThrow("Denied");
    expect(list).not.toHaveBeenCalled();
  });

  it("shows each vendor's plan, pass, counts and dates with the fleet figures", async () => {
    await render_();
    expect(screen.getByRole("link", { name: "Coffee" })).toHaveAttribute(
      "href",
      "/admin/vendors/a",
    );
    for (const text of ["Pro", "2026-10-02", "2026-10-01", "Needs a look"]) {
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(screen.getByText("4h")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Expiring" })).toHaveAttribute(
      "href",
      "/admin/vendors?status=expiring",
    );
    expect(screen.getByRole("link", { name: /next/i })).toHaveAttribute(
      "href",
      "/admin/vendors?page=2",
    );
  });

  it("passes the validated search, status and page to the read", async () => {
    await render_({ q: " kopi ", status: "expiring", page: "2" });
    expect(list).toHaveBeenCalledWith({
      q: "kopi",
      status: "expiring",
      page: 2,
      filters: {},
    });
  });

  it("shows a failed state, never an empty list, when the read fails", async () => {
    list.mockRejectedValue(new Error("down"));
    await render_();
    expect(screen.queryByText("No vendors yet")).not.toBeInTheDocument();
    expect(screen.queryByText("Needs a look")).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /try again|retry/i }),
    ).toBeVisible();
  });
});
