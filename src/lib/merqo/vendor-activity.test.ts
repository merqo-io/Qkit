import { describe, it, expect } from "vitest";
import { computeVendorActivity } from "./vendor-activity";
import { MS_PER_DAY } from "../utils";

const NOW = Date.parse("2026-08-27T00:00:00Z");
const daysAgo = (n: number) => new Date(NOW - n * MS_PER_DAY).toISOString();

const vendor = { id: "v1", paid: false, created_at: daysAgo(30) };

describe("computeVendorActivity", () => {
  it("aggregates orders/revenue/booths and reuses admin-vendor-health's status", () => {
    const booths = [
      { id: "b1", vendor_id: "v1", created_at: daysAgo(25), is_active: true },
      { id: "b2", vendor_id: "v1", created_at: daysAgo(20), is_active: false },
    ];
    const orders = [
      {
        booth_id: "b1",
        status: "completed",
        total_cents: 1000,
        created_at: daysAgo(1),
      },
      {
        booth_id: "b1",
        status: "completed",
        total_cents: 2000,
        created_at: daysAgo(5),
      },
      // outside the 30d window
      {
        booth_id: "b1",
        status: "completed",
        total_cents: 5000,
        created_at: daysAgo(40),
      },
      // cancelled — excluded from both revenue and health's order count
      {
        booth_id: "b1",
        status: "cancelled",
        total_cents: 9999,
        created_at: daysAgo(1),
      },
    ];

    const result = computeVendorActivity(
      vendor,
      {
        booths: booths,
        orders: orders,
        passExpiresAt: null,
        hasOpenMessage: false,
      },
      NOW,
    );

    expect(result.active).toBe(true);
    expect(result.plan).toBe("free");
    expect(result.status).toBe("healthy");
    expect(result.metrics).toEqual([
      { label: "Orders (30d)", value: "2" },
      { label: "Revenue (30d)", value: "S$30.00" },
      { label: "Booths", value: "1/2" },
    ]);
    expect(result.lastActivityAt).toBe(daysAgo(1));
  });

  it("an open help request flips status to attention, matching the admin console", () => {
    const result = computeVendorActivity(
      vendor,
      { booths: [], orders: [], passExpiresAt: null, hasOpenMessage: true },
      NOW,
    );
    expect(result.status).toBe("attention");
  });

  it("a vendor with nothing yet has zeroed metrics and a null lastActivityAt", () => {
    const fresh = { id: "v2", paid: false, created_at: daysAgo(1) };
    const result = computeVendorActivity(
      fresh,
      { booths: [], orders: [], passExpiresAt: null, hasOpenMessage: false },
      NOW,
    );

    expect(result.active).toBe(true);
    expect(result.status).toBe("new");
    expect(result.metrics).toEqual([
      { label: "Orders (30d)", value: "0" },
      { label: "Revenue (30d)", value: "S$0.00" },
      { label: "Booths", value: "0/0" },
    ]);
    expect(result.lastActivityAt).toBeNull();
  });

  it("a live pass expiring within 48h wins over an older healthy order history", () => {
    const result = computeVendorActivity(
      vendor,
      {
        booths: [
          {
            id: "b1",
            vendor_id: "v1",
            created_at: daysAgo(25),
            is_active: true,
          },
        ],
        orders: [
          {
            booth_id: "b1",
            status: "completed",
            total_cents: 500,
            created_at: daysAgo(1),
          },
        ],
        passExpiresAt: new Date(NOW + 10 * 3_600_000).toISOString(),
        hasOpenMessage: false,
      },
      NOW,
    );
    expect(result.status).toBe("expiring");
  });

  it("a paid vendor is reported with plan pro", () => {
    const pro = { id: "v3", paid: true, created_at: daysAgo(10) };
    const result = computeVendorActivity(
      pro,
      { booths: [], orders: [], passExpiresAt: null, hasOpenMessage: false },
      NOW,
    );
    expect(result.plan).toBe("pro");
  });

  describe("firstOrderAt", () => {
    const b = (id: string) => ({
      id,
      vendor_id: "v1",
      created_at: daysAgo(50),
      is_active: true,
    });
    const o = (booth_id: string, days: number, status = "completed") => ({
      booth_id,
      status,
      total_cents: 100,
      created_at: daysAgo(days),
    });
    const run = (
      booths: ReturnType<typeof b>[],
      orders: ReturnType<typeof o>[],
    ) =>
      computeVendorActivity(
        vendor,
        { booths, orders, passExpiresAt: null, hasOpenMessage: false },
        NOW,
      ).firstOrderAt;

    it("is null with no orders", () => {
      expect(run([b("b1")], [])).toBeNull();
    });
    it("is the earliest order of a single booth", () => {
      expect(run([b("b1")], [o("b1", 2), o("b1", 9), o("b1", 4)])).toBe(
        daysAgo(9),
      );
    });
    it("is the earliest order across several booths", () => {
      expect(
        run([b("b1"), b("b2")], [o("b1", 3), o("b2", 12), o("b1", 7)]),
      ).toBe(daysAgo(12));
    });
    it("ignores cancelled orders", () => {
      expect(run([b("b1")], [o("b1", 20, "cancelled"), o("b1", 5)])).toBe(
        daysAgo(5),
      );
      expect(run([b("b1")], [o("b1", 20, "cancelled")])).toBeNull();
    });
  });

  it("ignores test orders for counts, revenue and the first-order date", () => {
    const booths = [
      { id: "b1", vendor_id: "v1", created_at: daysAgo(25), is_active: true },
    ];
    const orders = [
      {
        booth_id: "b1",
        status: "preparing",
        total_cents: 700,
        created_at: daysAgo(10),
        is_test: true,
      },
    ];
    const result = computeVendorActivity(
      vendor,
      { booths, orders, passExpiresAt: null, hasOpenMessage: false },
      NOW,
    );
    expect(result.metrics[0]).toEqual({ label: "Orders (30d)", value: "0" });
    expect(result.firstOrderAt).toBeNull();
    expect(result.lastActivityAt).toBeNull();
  });
});
