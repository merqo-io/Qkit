import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdmin, createServiceClient } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  createServiceClient: vi.fn(),
}));
vi.mock("@/lib/admin/access", () => ({ requireAdmin }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import OrdersPage from "./page";
import OrderDetailPage from "./[id]/page";
import EventsPage from "../events/page";

describe("admin order inspector routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
  });

  it("404 for non-admins before touching any data", async () => {
    await expect(
      OrdersPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(
      OrderDetailPage({ params: Promise.resolve({ id: "x" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(
      EventsPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("gives notFound for a malformed order id", async () => {
    requireAdmin.mockResolvedValue({ user: { id: "a" } });
    await expect(
      OrderDetailPage({ params: Promise.resolve({ id: "not-a-uuid" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(createServiceClient).not.toHaveBeenCalled();
  });
});
