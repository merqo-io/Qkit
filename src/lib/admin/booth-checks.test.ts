import { describe, expect, it } from "vitest";
import { checkBooth, type BoothSnapshot } from "./booth-checks";

const HEALTHY: BoothSnapshot = {
  isActive: true,
  menuItemCount: 3,
  availableItemCount: 2,
  hours: null,
  payment: { kind: "paynow" },
  printEnabled: false,
  printkitLocationId: null,
  counterOps: true,
  maxBooths: null,
  isOldestActiveBooth: true,
  pickupScanEnabled: false,
  walkupDefault: false,
  readyAutoClearMin: 3,
};

const ids = (patch: Partial<BoothSnapshot>) =>
  checkBooth({ ...HEALTHY, ...patch }).map((c) => c.id);

describe("checkBooth", () => {
  it("reports nothing for a healthy booth", () => {
    expect(checkBooth(HEALTHY)).toEqual([]);
  });

  it("payment marker: flags a non-null value paymentKindOf cannot read", () => {
    expect(ids({ payment: { kind: "stripe" } })).toContain(
      "payment-marker-unreadable",
    );
    expect(ids({ payment: "garbage" })).toContain("payment-marker-unreadable");
  });

  it("payment marker: stays quiet for null, absent and readable markers", () => {
    expect(ids({ payment: null })).toEqual([]);
    expect(ids({ payment: undefined })).toEqual([]);
    expect(ids({ payment: { kind: "pointer" } })).toEqual([]);
  });

  it("printing (migration 0090): print_enabled without a printkit location id is an error", () => {
    const found = checkBooth({ ...HEALTHY, printEnabled: true });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      id: "print-no-location",
      severity: "error",
    });
  });

  it("printing (migration 0090): quiet when a location id exists or printing is off", () => {
    expect(ids({ printEnabled: true, printkitLocationId: "loc_1" })).toEqual(
      [],
    );
    expect(ids({ printEnabled: false, printkitLocationId: null })).toEqual([]);
  });

  it("printing (counter-ops.ts): warns when the plan lacks counter ops", () => {
    expect(
      ids({
        printEnabled: true,
        printkitLocationId: "loc_1",
        counterOps: false,
      }),
    ).toEqual(["print-not-entitled"]);
  });

  it("printing (counter-ops.ts): quiet when counter ops is included or printing is off", () => {
    expect(
      ids({
        printEnabled: true,
        printkitLocationId: "loc_1",
        counterOps: true,
      }),
    ).toEqual([]);
    expect(ids({ printEnabled: false, counterOps: false })).toEqual([]);
  });

  it("menu: an active booth with no items is an error", () => {
    expect(ids({ menuItemCount: 0, availableItemCount: 0 })).toEqual([
      "menu-empty",
    ]);
  });

  it("menu: a paused booth with no items is fine", () => {
    expect(
      ids({ isActive: false, menuItemCount: 0, availableItemCount: 0 }),
    ).toEqual([]);
  });

  it("menu (place_order rejects available=false, migration 0127): every item sold out is an error", () => {
    expect(ids({ menuItemCount: 4, availableItemCount: 0 })).toEqual([
      "menu-all-sold-out",
    ]);
  });

  it("menu (migration 0127): one available item is enough, and a paused booth is ignored", () => {
    expect(ids({ menuItemCount: 4, availableItemCount: 1 })).toEqual([]);
    expect(
      ids({ isActive: false, menuItemCount: 4, availableItemCount: 0 }),
    ).toEqual([]);
  });

  it("hours (isBoothOpen): a weekly schedule with every day closed warns", () => {
    const closed = {
      mon: null,
      tue: null,
      wed: null,
      thu: null,
      fri: null,
      sat: null,
      sun: null,
    };
    expect(ids({ hours: { mode: "weekly", days: closed } })).toEqual([
      "hours-never-open",
    ]);
  });

  it("hours (isBoothOpen): quiet with one open day, daily hours, no hours, or a paused booth", () => {
    const days = {
      mon: null,
      tue: null,
      wed: null,
      thu: null,
      fri: { open: "09:00", close: "17:00" },
      sat: null,
      sun: null,
    };
    expect(ids({ hours: { mode: "weekly", days } })).toEqual([]);
    expect(
      ids({ hours: { mode: "daily", open: "09:00", close: "17:00" } }),
    ).toEqual([]);
    expect(ids({ hours: null })).toEqual([]);
    const none = { ...days, fri: null };
    expect(
      ids({ isActive: false, hours: { mode: "weekly", days: none } }),
    ).toEqual([]);
  });

  it("servability (booth_servable, migration 0038): a second active booth on a capped plan is an error", () => {
    expect(ids({ maxBooths: 1, isOldestActiveBooth: false })).toEqual([
      "not-servable",
    ]);
  });

  it("servability (booth_servable): quiet for the oldest booth, an uncapped plan, or a paused booth", () => {
    expect(ids({ maxBooths: 1, isOldestActiveBooth: true })).toEqual([]);
    expect(ids({ maxBooths: null, isOldestActiveBooth: false })).toEqual([]);
    expect(
      ids({ isActive: false, maxBooths: 1, isOldestActiveBooth: false }),
    ).toEqual([]);
  });

  it("pickup (sweep_stale_orders, migration 0142): auto-clear set with pickup on is inert", () => {
    const found = checkBooth({
      ...HEALTHY,
      pickupScanEnabled: true,
      readyAutoClearMin: 3,
    });
    expect(found.map((c) => c.id)).toEqual(["pickup-auto-clear-inert"]);
    expect(found[0].message).toContain("3 minute");
  });

  it("pickup (migration 0142): quiet when auto-clear is off or pickup is off", () => {
    expect(ids({ pickupScanEnabled: true, readyAutoClearMin: null })).toEqual(
      [],
    );
    expect(ids({ pickupScanEnabled: false, readyAutoClearMin: 3 })).toEqual([]);
  });

  it("pickup (migrations 0080 and 0142): pickup with walk-up default warns", () => {
    expect(
      ids({
        pickupScanEnabled: true,
        walkupDefault: true,
        readyAutoClearMin: null,
      }),
    ).toEqual(["pickup-walkup-no-qr"]);
  });

  it("pickup (migration 0080): quiet when walk-up default is off or pickup is off", () => {
    expect(
      ids({
        pickupScanEnabled: true,
        walkupDefault: false,
        readyAutoClearMin: null,
      }),
    ).toEqual([]);
    expect(ids({ pickupScanEnabled: false, walkupDefault: true })).toEqual([]);
  });

  it("orders errors before warnings", () => {
    const found = checkBooth({
      ...HEALTHY,
      payment: "x",
      menuItemCount: 0,
      availableItemCount: 0,
    });
    expect(found.map((c) => c.severity)).toEqual(["error", "warn"]);
  });
});
