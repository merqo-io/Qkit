import { describe, expect, it } from "vitest";
import {
  buildBoothSnapshot,
  checksForBooth,
  describeHours,
  inspectBooth,
  oldestActiveBoothId,
  readBoardSettings,
  summarizeMenu,
  type InspectInput,
  type InspectedBoothRow,
} from "./booth-inspector";

const booth: InspectedBoothRow = {
  id: "b1",
  vendor_id: "v1",
  name: "Kopi",
  short_code: "abc123",
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
  hours: null,
  menu_items: [
    { id: "1", available: true, option_groups: [{ id: "g" }] },
    { id: "2", available: false },
  ],
  payment: { kind: "paynow" },
  paykit_booking_id: null,
  print_enabled: false,
  printkit_location_id: null,
  pickup_scan_enabled: false,
  walkup_default: false,
  requires_arrival_confirm: false,
  daily_cup_cap: null,
  max_items_per_order: null,
};

const input: InspectInput = {
  booth,
  siblings: [{ id: "b1", created_at: booth.created_at, is_active: true }],
  boardSettings: { ready_auto_clear_min: null },
  entitlement: {
    tier: "qkit",
    founder: false,
    counterOps: true,
    maxBooths: null,
    stockCaps: true,
    discountCodes: true,
    autoCloseHours: true,
  },
};

describe("summarizeMenu", () => {
  it("counts items, sold out and option groups", () => {
    expect(summarizeMenu(booth.menu_items)).toEqual({
      itemCount: 2,
      soldOutCount: 1,
      availableCount: 1,
      withOptionGroups: 1,
    });
  });

  it("treats an unreadable menu as empty", () => {
    expect(summarizeMenu("nope").itemCount).toBe(0);
    expect(summarizeMenu(null).itemCount).toBe(0);
  });
});

describe("readBoardSettings", () => {
  it("overlays stored keys on the defaults", () => {
    expect(readBoardSettings({ aging_min: 9 }).aging_min).toBe(9);
    expect(readBoardSettings({ aging_min: 9 }).overdue_min).toBe(10);
  });

  it("falls back to defaults for a non-object", () => {
    expect(readBoardSettings(null).ready_auto_clear_min).toBe(3);
    expect(readBoardSettings([1]).ready_auto_clear_min).toBe(3);
  });
});

describe("oldestActiveBoothId", () => {
  it("picks the oldest active booth and ignores paused ones", () => {
    expect(
      oldestActiveBoothId([
        { id: "a", created_at: "2026-01-01", is_active: false },
        { id: "c", created_at: "2026-03-01", is_active: true },
        { id: "b", created_at: "2026-02-01", is_active: true },
      ]),
    ).toBe("b");
  });

  it("is null with no active booth", () => {
    expect(oldestActiveBoothId([])).toBeNull();
  });
});

describe("describeHours", () => {
  it("describes no hours, daily and weekly", () => {
    expect(describeHours(null)[0]).toContain("No hours");
    expect(
      describeHours({ mode: "daily", open: "09:00", close: "17:00" }),
    ).toEqual(["Daily 09:00 to 17:00"]);
    const days = {
      mon: { open: "09:00", close: "17:00" },
      tue: null,
      wed: null,
      thu: null,
      fri: null,
      sat: null,
      sun: null,
    };
    const lines = describeHours({ mode: "weekly", days });
    expect(lines).toHaveLength(7);
    expect(lines[0]).toContain("09:00 to 17:00");
    expect(lines[1]).toContain("closed");
  });
});

describe("buildBoothSnapshot and checksForBooth", () => {
  it("reads the auto-clear minutes from board settings", () => {
    expect(buildBoothSnapshot(input).readyAutoClearMin).toBeNull();
    expect(
      buildBoothSnapshot({ ...input, boardSettings: {} }).readyAutoClearMin,
    ).toBe(3);
  });

  it("marks a later booth as not oldest and flags it on a capped plan", () => {
    const later = {
      ...input,
      siblings: [
        { id: "b0", created_at: "2025-01-01", is_active: true },
        { id: "b1", created_at: booth.created_at, is_active: true },
      ],
      entitlement: { ...input.entitlement, maxBooths: 1 },
    };
    expect(checksForBooth(later).map((c) => c.id)).toContain("not-servable");
  });
});

describe("inspectBooth", () => {
  const result = inspectBooth({
    ...input,
    lastOrderAt: "2026-06-01T10:30:00Z",
    ordersToday: 4,
  });
  const value = (title: string, label: string) =>
    result.sections
      .find((s) => s.title === title)
      ?.rows.find((r) => r.label === label)?.value;

  it("shapes identity, payment, menu and activity", () => {
    expect(value("Identity", "Order link")).toBe("/o/abc123");
    expect(value("Payment", "Marker kind")).toBe("paynow");
    expect(value("Menu", "Sold out")).toBe("1");
    expect(value("Activity", "Orders today (SGT)")).toBe("4");
    expect(value("Activity", "Last order")).toBe("2026-06-01 10:30");
  });

  it("notes that pickup booths skip auto-clear", () => {
    const pickup = inspectBooth({
      ...input,
      booth: { ...booth, pickup_scan_enabled: true },
      boardSettings: {},
      lastOrderAt: null,
      ordersToday: 0,
    });
    const row = pickup.sections
      .find((s) => s.title === "Ordering mode")
      ?.rows.find((r) => r.label === "Ready auto-clear");
    expect(row?.value).toContain("skipped");
  });

  it("never exposes tokens or chat ids in any value", () => {
    const text = JSON.stringify(result.sections).toLowerCase();
    expect(text).not.toContain("token");
    expect(text).not.toContain("chat");
  });
});
