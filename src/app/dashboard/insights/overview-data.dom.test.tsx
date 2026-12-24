// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { fakeOrdersClient } from "@/test/fixtures/fake-orders-client";

const { db } = vi.hoisted(() => ({
  db: { booths: [] as object[], orders: [] as object[] },
}));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  requireEntitledVendor: async () => ({
    vendor: { id: "v1" },
    entitlement: { statsRanges: ["24h", "7d"] },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () =>
    fakeOrdersClient(db as Record<string, Record<string, unknown>[]>),
}));

import { OverviewData } from "./overview-data";

const old = {
  id: "o1",
  booth_id: "b1",
  order_number: "0001",
  payment_status: "confirmed",
  is_test: false,
  created_at: "2020-01-01T00:00:00Z",
};

async function renderOverview() {
  render(await OverviewData({ nowMs: Date.parse("2026-06-12T05:00:00Z") }));
}

beforeEach(() => {
  cleanup();
  db.booths = [{ id: "b1", vendor_id: "v1", menu_items: [] }];
  db.orders = [];
});

describe("OverviewData empty states", () => {
  it("says the period is empty when the vendor has older orders", async () => {
    db.orders = [old];
    await renderOverview();
    expect(screen.getByText("No orders in this period")).toBeInTheDocument();
    expect(screen.queryByText("No orders yet")).not.toBeInTheDocument();
  });

  it("keeps the first-time state when the only older orders are not sales", async () => {
    db.orders = [
      { ...old, is_test: true },
      { ...old, order_number: null, payment_status: "pending" },
    ];
    await renderOverview();
    expect(screen.getByText("No orders yet")).toBeInTheDocument();
    expect(
      screen.queryByText("No orders in this period"),
    ).not.toBeInTheDocument();
  });
});
