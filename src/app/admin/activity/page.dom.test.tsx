// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { requireAdmin, listActivity } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  listActivity: vi.fn(),
}));
vi.mock("@/lib/admin/access", () => ({ requireAdmin }));
vi.mock("@/lib/admin-activity", () => ({ listActivity }));

import ActivityPage from "./page";

const load = async (params: Record<string, string> = {}) =>
  render(await ActivityPage({ searchParams: Promise.resolve(params) }));

beforeEach(() => {
  vi.clearAllMocks();
  requireAdmin.mockResolvedValue({ user: { id: "staff" } });
  listActivity.mockResolvedValue({ rows: [], total: 0 });
});

describe("admin Activity page", () => {
  it("refuses a non-admin before reading", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(load()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(listActivity).not.toHaveBeenCalled();
  });

  it("passes the URL filters, historical action names included", async () => {
    await load({
      action: "cancel_order",
      from: "2026-12-01",
      page: "2",
      vendor: "abc",
    });
    expect(listActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "cancel_order",
        from: "2026-12-01",
        page: 2,
        vendor: "abc",
      }),
    );
  });

  it("shows the failed state rather than an empty log", async () => {
    listActivity.mockResolvedValue(null);
    await load();
    expect(screen.queryByText(/no activity/i)).not.toBeInTheDocument();
    expect(screen.getByText(/could not|couldn.t/i)).toBeInTheDocument();
  });
});
