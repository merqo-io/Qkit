// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";

const { gate, load, resolve } = vi.hoisted(() => ({
  gate: vi.fn(),
  load: vi.fn(),
  resolve: vi.fn(),
}));
vi.mock("@/lib/admin/access", () => ({ requireAdmin: gate }));
vi.mock("@/lib/admin-vendors", () => ({
  loadVendor: load,
  loadFailed: () => null,
}));
vi.mock("next/link", () => ({
  default: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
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

const ID = "3f1c9a52-7b8e-4d6a-9c1e-2a5b6d7e8f90";
const created_at = "2026-01-01T12:55:00Z";
const vendor = {
  name: "Coffee stall",
  id: "3f1c9a52-7b8e-4d6a-9c1e-2a5b6d7e8f90",
  status: "attention",
  concerns: ["attention", "expiring", "stuck"],
  createdAt: created_at,
  showcased: true,
  entitlement: {
    tier: "qkit",
    founder: true,
    eventPass: {
      startsAt: "2026-12-01T00:00:00Z",
      endsAt: "2026-12-30T00:00:00Z",
    },
  },
  paid: true,
  passHoursLeft: 36,
  orderCount: 3,
  revenueCents: 600,
  daysSinceLastOrder: 0,
  firstBoothAt: created_at,
  firstOrderAt: null,
  booths: [
    { id: "b1", name: "Kopi Cart", isActive: true, errors: 1, warnings: 2 },
    { id: "b2", name: "Tea Cart", isActive: false, errors: 0, warnings: 0 },
  ],
  recentOrders: [
    {
      id: "o1",
      order_number: "12",
      boothName: "Kopi Cart",
      status: "ready",
      total_cents: 450,
      created_at,
    },
  ],
  messages: [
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
  ],
  activity: [],
};

const renderPage = async () =>
  render(await VendorPage({ params: Promise.resolve({ id: ID }) }));

beforeEach(() => {
  vi.clearAllMocks();
  gate.mockResolvedValue({ id: "admin" });
  load.mockResolvedValue(vendor);
});

describe("admin vendor page", () => {
  it("gates access before reading vendor data", async () => {
    gate.mockRejectedValue(new Error("Denied"));
    await expect(renderPage()).rejects.toThrow("Denied");
    expect(load).not.toHaveBeenCalled();
  });

  it("is not found for an unknown vendor", async () => {
    load.mockResolvedValue(undefined);
    await expect(renderPage()).rejects.toThrow("NOT_FOUND");
  });

  it("shows a failed state, not empty panels, when a read fails", async () => {
    load.mockRejectedValue(new Error("down"));
    await renderPage();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not load this vendor.",
    );
    expect(
      screen.queryByRole("heading", { name: "Recent activity" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("No booths yet.")).not.toBeInTheDocument();
    expect(screen.queryByTestId("showcase")).not.toBeInTheDocument();
  });

  it("keeps the rest of the page when only activity cannot be read", async () => {
    load.mockResolvedValue({ ...vendor, activity: null });
    await renderPage();
    expect(
      screen.getByRole("heading", { level: 1, name: "Coffee stall" }),
    ).toBeInTheDocument();
    expect(screen.getByText("1 open help request")).toBeInTheDocument();
    expect(screen.getByText("Revenue")).toBeInTheDocument();
    expect(screen.getByTestId("showcase")).toHaveTextContent("true");
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
    ).toEqual([
      "Actions",
      "Needs attention",
      "Activation",
      "Booths",
      "Recent orders",
      "Help requests",
      "Plan",
      "Recent activity",
    ]);
    const recent = within(
      screen.getByRole("region", { name: "Recent activity" }),
    );
    expect(recent.getByRole("alert")).toHaveTextContent(
      "Could not load recent activity.",
    );
    expect(recent.getByRole("link", { name: "Try again" })).toHaveAttribute(
      "href",
      "?",
    );
    expect(recent.getByRole("link", { name: "All activity" })).toHaveAttribute(
      "href",
      `/admin/activity?vendor=${ID}`,
    );
    expect(
      screen.queryByText("No activity recorded yet."),
    ).not.toBeInTheDocument();
  });

  it("says nothing was recorded for an empty activity list", async () => {
    await renderPage();
    expect(screen.getByText("No activity recorded yet.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("orders header, actions, attention, panels and recent activity", async () => {
    await renderPage();
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
    ).toEqual([
      "Actions",
      "Needs attention",
      "Activation",
      "Booths",
      "Recent orders",
      "Help requests",
      "Plan",
      "Recent activity",
    ]);
    expect(screen.getByText("Pro · pass 36h")).toBeInTheDocument();
    expect(screen.getByText("S$6.00")).toBeInTheDocument();
    expect(screen.getByText("1/2")).toBeInTheDocument();
    expect(screen.getByText("0d ago")).toBeInTheDocument();
    expect(screen.getByText("Pro (founder)")).toBeInTheDocument();
    expect(
      screen.getByText("Event Pass 2026-12-01 to 2026-12-30"),
    ).toBeVisible();
    expect(screen.getByTestId("showcase")).toHaveTextContent("true");
    expect(screen.getByRole("link", { name: "All activity" })).toHaveAttribute(
      "href",
      `/admin/activity?vendor=${ID}`,
    );
  });

  it("puts Activation and Booths in the first panel column", async () => {
    await renderPage();
    const columnOf = (name: string) =>
      screen.getByRole("region", { name }).parentElement;
    const first = columnOf("Activation");
    const second = columnOf("Recent orders");
    expect(second).not.toBe(first);
    expect(columnOf("Booths")).toBe(first);
    expect(columnOf("Help requests")).toBe(second);
    expect(columnOf("Plan")).toBe(second);
  });

  it("lists every concern and links with the loaded ID", async () => {
    render(
      await VendorPage({
        params: Promise.resolve({ id: ID.toUpperCase() }),
      }),
    );
    expect(screen.getByText("1 open help request")).toBeInTheDocument();
    expect(screen.getByText("Event pass ends in 36h")).toBeInTheDocument();
    expect(screen.getByText("Setup has stalled")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All activity" })).toHaveAttribute(
      "href",
      `/admin/activity?vendor=${ID}`,
    );
  });

  it("keeps booth checks, order links and help requests", async () => {
    await renderPage();
    expect(screen.getByRole("link", { name: "Kopi Cart" })).toHaveAttribute(
      "href",
      "/admin/booths/b1",
    );
    expect(screen.getByLabelText("1 config errors")).toBeInTheDocument();
    expect(screen.getByLabelText("2 config warnings")).toBeInTheDocument();
    expect(screen.getByText("Paused")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /#12/ })).toHaveAttribute(
      "href",
      "/admin/orders/o1",
    );
    expect(screen.getByText("1 open help request")).toBeInTheDocument();
    expect(screen.getByText("custom")).toBeInTheDocument();
    expect(screen.getByText("Resolved")).toBeInTheDocument();
    expect(resolve).toHaveBeenCalledExactlyOnceWith({ id: "open" });
  });
});
