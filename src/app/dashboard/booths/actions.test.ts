import { describe, expect, it, vi, beforeEach } from "vitest";
import { ENTITLEMENTS } from "@/lib/plan.fixtures";
import type { BoothFormInput, MenuItemFormInput } from "@/lib/schemas";
import {
  saveBooth,
  saveMenuCategories,
  saveMenuItems,
  saveModifierGroups,
  toggleBoothActive,
  deleteBooth,
} from "./actions";
import { seedSampleMenu } from "./seed-sample-menu";
import { MENU_CONFLICT_ERROR } from "./menu-conflict";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// after() needs a live request scope; run the callback inline instead.
vi.mock("next/server", () => ({
  after: (fn: () => unknown) => void fn(),
}));

const { sweepUnsavedUploadsMock } = vi.hoisted(() => ({
  sweepUnsavedUploadsMock: vi.fn(),
}));
vi.mock("./sweep-unsaved-uploads", () => ({
  sweepUnsavedUploads: sweepUnsavedUploadsMock,
}));

// Only paykit's answer is faked: `setupKind` is the real mapping from it to
// the marker's kind.
const { vendorPaymentSetupMock } = vi.hoisted(() => ({
  vendorPaymentSetupMock: vi.fn(),
}));
vi.mock("@/lib/paykit/payment-setup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/paykit/payment-setup")>()),
  vendorPaymentSetup: vendorPaymentSetupMock,
}));

const { registerPrintLocationMock } = vi.hoisted(() => ({
  registerPrintLocationMock: vi.fn(),
}));
vi.mock("@/lib/printkit/client", () => ({
  registerPrintLocation: registerPrintLocationMock,
}));

// Mock the entitlement loader and the supabase server client. saveBooth's entry
// order is: parse → loadEntitlement → count-cap checks (no DB) → strip
// hours/stock → createServerClient → active-booth gate → insert|update.
//
// The supabase client models the "booths" chains saveBooth/deleteBooth use:
//  - active-booth COUNT:  select("id",{count,head:true}).eq.eq[.neq]  (awaited directly)
//  - INSERT (create):     insert(row).select("id").single()
//  - UPDATE (edit):       update(row).eq("id").select("id").maybeSingle()
//                         (preceded by a prev-image read select().eq().maybeSingle())
//  - DELETE:              delete({count:"exact"}).eq("id")  (awaited directly;
//                         deleteBooth's own booth read reuses the prevResult shape)
const h = vi.hoisted(() => {
  const state = {
    count: 0 as number,
    countError: null as { message: string } | null,
    insertResult: { data: { id: "b-new" }, error: null } as {
      data: { id: string } | null;
      error: { message: string } | null;
    },
    updateResult: { data: { id: "b-edit" }, error: null } as {
      data: { id: string } | null;
      error: { message: string } | null;
    },
    prevResult: { data: null } as { data: unknown },
    deleteResult: { count: 1, error: null } as {
      count: number | null;
      error: { message: string } | null;
    },
    authUser: { id: "v1" } as { id: string } | null,
  };
  return {
    state,
    loadEntitlementMock: vi.fn(),
    insertSpy: vi.fn(),
    updateSpy: vi.fn(),
    updateEqSpy: vi.fn(),
    deleteSpy: vi.fn(),
    neqSpy: vi.fn(),
    removeSpy: vi.fn(),
  };
});

vi.mock("@/lib/supabase/get-entitlement", () => ({
  loadEntitlement: h.loadEntitlementMock,
}));

vi.mock("@/lib/supabase/server", () => {
  const makeClient = () =>
    Promise.resolve({
      auth: {
        getUser: () => Promise.resolve({ data: { user: h.state.authUser } }),
      },
      from: () => ({
        select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
          if (opts?.head) {
            // Active-booth COUNT query — the builder itself is awaited.
            const builder = {
              eq: () => builder,
              neq: (...args: unknown[]) => {
                h.neqSpy(...args);
                return builder;
              },
              then: (
                resolve: (v: {
                  count: number;
                  error: { message: string } | null;
                }) => void,
              ) => resolve({ count: h.state.count, error: h.state.countError }),
            };
            return builder;
          }
          // Prev-image read (update path) / booth read (delete path).
          return {
            eq: () => ({
              maybeSingle: () => Promise.resolve(h.state.prevResult),
            }),
          };
        },
        insert: (row: unknown) => {
          h.insertSpy(row);
          return {
            select: () => ({
              single: () => Promise.resolve(h.state.insertResult),
            }),
          };
        },
        update: (row: unknown) => {
          h.updateSpy(row);
          const chain = {
            eq: (col: string, val: unknown) => {
              h.updateEqSpy(col, val);
              return chain;
            },
            select: () => ({
              maybeSingle: () => Promise.resolve(h.state.updateResult),
            }),
          };
          return chain;
        },
        delete: (opts: unknown) => {
          h.deleteSpy(opts);
          return {
            eq: () => Promise.resolve(h.state.deleteResult),
          };
        },
      }),
      storage: {
        from: (bucket: string) => ({
          remove: (paths: string[]) => {
            h.removeSpy(bucket, paths);
            return Promise.resolve({ error: null });
          },
        }),
      },
    });
  return {
    createServerClient: makeClient,
    createServiceClient: makeClient,
  };
});

const BOOTH_ID = "00000000-0000-4000-8000-000000000001";

function makeItem(over: Partial<MenuItemFormInput> = {}): MenuItemFormInput {
  return {
    id: "i1",
    name: "Coffee",
    description: "",
    available: true,
    ...over,
  };
}

function makeBooth(over: Partial<BoothFormInput> = {}): BoothFormInput {
  return {
    name: "Kopitiam Cart",
    image_url: null,
    is_active: false,
    hours: null,
    menu_categories: [],
    takes_payment: false,
    social_links: null,
    requires_arrival_confirm: false,
    walkup_default: false,
    print_enabled: false,
    pickup_scan_enabled: false,
    paykit_booking_id: null,
    daily_cup_cap: null,
    max_items_per_order: null,
    ...over,
  };
}

beforeEach(() => {
  h.loadEntitlementMock
    .mockReset()
    .mockResolvedValue({ user: { id: "v1" }, entitlement: ENTITLEMENTS.free });
  h.insertSpy.mockReset();
  h.updateSpy.mockReset();
  h.updateEqSpy.mockReset();
  h.state.updateResult = { data: { id: "b-edit" }, error: null };
  h.deleteSpy.mockReset();
  h.neqSpy.mockReset();
  h.removeSpy.mockReset();
  h.state.count = 0;
  h.state.countError = null;
  h.state.insertResult = { data: { id: "b-new" }, error: null };
  h.state.updateResult = { data: { id: "b-edit" }, error: null };
  h.state.prevResult = { data: null };
  h.state.deleteResult = { count: 1, error: null };
  h.state.authUser = { id: "v1" };
  vendorPaymentSetupMock
    .mockReset()
    .mockResolvedValue({ state: "paynow", name: "Cart" });
  registerPrintLocationMock.mockReset().mockResolvedValue({
    ok: true,
    data: { id: "loc-1" },
  });
  sweepUnsavedUploadsMock.mockReset().mockResolvedValue(undefined);
});

describe("unsaved-upload sweep scheduling", () => {
  it("sweeps the vendor's folder after a successful booth save", async () => {
    const res = await saveBooth(makeBooth());
    expect(res.success).toBe(true);
    expect(sweepUnsavedUploadsMock).toHaveBeenCalledTimes(1);
    expect(sweepUnsavedUploadsMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "v1" }),
    );
  });

  it("does not sweep when the booth save fails", async () => {
    h.state.insertResult = { data: null, error: { message: "boom" } };
    const res = await saveBooth(makeBooth());
    expect(res.success).toBe(false);
    expect(sweepUnsavedUploadsMock).not.toHaveBeenCalled();
  });

  it("sweeps after a successful menu save, not after a rejected one", async () => {
    h.state.prevResult = { data: { menu_items: [], menu_revision: 2 } };
    expect((await saveMenuItems(BOOTH_ID, [makeItem()], 2)).success).toBe(true);
    expect(sweepUnsavedUploadsMock).toHaveBeenCalledTimes(1);

    sweepUnsavedUploadsMock.mockClear();
    h.state.updateResult = { data: null, error: { message: "boom" } };
    expect((await saveMenuItems(BOOTH_ID, [makeItem()], 2)).success).toBe(
      false,
    );
    expect(sweepUnsavedUploadsMock).not.toHaveBeenCalled();
  });
});

describe("saveBooth entitlement enforcement", () => {
  it("(c) silently strips hours on a free-plan save", async () => {
    const input = makeBooth({
      hours: { mode: "daily", open: "09:00", close: "17:00" },
    });
    // Sanity: the input really did carry the field we expect to be dropped.
    expect(input.hours).not.toBeNull();

    const res = await saveBooth(input);

    expect(res).toEqual({ success: true, boothId: "b-new" });
    expect(h.insertSpy).toHaveBeenCalledTimes(1);
    const row = h.insertSpy.mock.calls[0][0] as {
      hours: unknown;
      vendor_id: string;
    };
    expect(row.hours).toBeNull();
    expect(row.vendor_id).toBe("v1");
  });

  it("strips the booth's daily total on a plan without stock caps, keeps the per-order limit", async () => {
    const res = await saveBooth(
      makeBooth({ daily_cup_cap: 200, max_items_per_order: 4 }),
    );

    expect(res.success).toBe(true);
    const row = h.insertSpy.mock.calls[0][0] as {
      daily_cup_cap: unknown;
      max_items_per_order: unknown;
    };
    expect(row.daily_cup_cap).toBeNull();
    expect(row.max_items_per_order).toBe(4);
  });

  it("leaves a stored daily total alone when editing on a plan without stock caps", async () => {
    await saveBooth(makeBooth({ boothId: BOOTH_ID, daily_cup_cap: 200 }));

    const row = h.updateSpy.mock.calls[0][0] as Record<string, unknown>;
    // Not nulled and not rewritten: the key is absent, so the stored value stays.
    expect(row).not.toHaveProperty("daily_cup_cap");
  });

  it("lets a plan without stock caps remove a stored daily total", async () => {
    await saveBooth(makeBooth({ boothId: BOOTH_ID, daily_cup_cap: null }));

    const row = h.updateSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(row.daily_cup_cap).toBeNull();
  });

  it("saves the booth's daily total on a plan with stock caps", async () => {
    h.loadEntitlementMock.mockResolvedValue({
      user: { id: "v1" },
      entitlement: { ...ENTITLEMENTS.free, stockCaps: true },
    });
    await saveBooth(makeBooth({ daily_cup_cap: 200 }));

    const row = h.insertSpy.mock.calls[0][0] as { daily_cup_cap: unknown };
    expect(row.daily_cup_cap).toBe(200);
  });

  it("(d) rejects activating a 2nd booth when one active booth already exists", async () => {
    h.state.count = 1; // one OTHER active booth
    const res = await saveBooth(makeBooth({ is_active: true }));

    expect(res).toEqual({
      success: false,
      error:
        "Your plan serves 1 open booth at a time. Pause another booth first.",
    });
    expect(h.insertSpy).not.toHaveBeenCalled();
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("(e) allows re-activating the SAME booth being edited (excluded via neq)", async () => {
    // The only active booth is this one — the query excludes it, so count is 0.
    h.state.count = 0;
    const res = await saveBooth(
      makeBooth({ boothId: BOOTH_ID, is_active: true }),
    );

    expect(res).toEqual({ success: true, boothId: "b-edit" });
    expect(h.neqSpy).toHaveBeenCalledWith("id", BOOTH_ID);
    expect(h.updateSpy).toHaveBeenCalledTimes(1);
    expect(h.insertSpy).not.toHaveBeenCalled();
  });

  it("(f) passes social_links through to the row untouched", async () => {
    const socialLinks = { instagram: "https://instagram.com/booth" };
    const res = await saveBooth(makeBooth({ social_links: socialLinks }));

    expect(res).toEqual({ success: true, boothId: "b-new" });
    const row = h.insertSpy.mock.calls[0][0] as { social_links: unknown };
    expect(row.social_links).toEqual(socialLinks);
  });
});

describe("saveMenuItems", () => {
  beforeEach(() => {
    h.state.prevResult = { data: { menu_items: [], menu_revision: 2 } };
  });

  it("rejects an invalid booth id without any DB calls", async () => {
    const res = await saveMenuItems("not-a-uuid", [makeItem()], 2);
    expect(res).toEqual({ success: false, error: "Invalid booth" });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("rejects malformed item data before any DB write", async () => {
    const res = await saveMenuItems(
      BOOTH_ID,
      [{ id: "i1", name: "", description: "", available: true }],
      2,
    );
    expect(res).toMatchObject({
      success: false,
      error: "Item 1: add a name",
    });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("rejects a menu over the item cap before any DB write", async () => {
    const items = Array.from({ length: 7 }, (_, i) =>
      makeItem({ id: `i${i}`, name: `Item ${i}` }),
    );
    const res = await saveMenuItems(BOOTH_ID, items, 2);

    expect(res).toEqual({
      success: false,
      error: "Your plan allows up to 6 menu items. Remove some to add more.",
    });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("rejects an item over the option-group cap before any DB write", async () => {
    const option_groups = Array.from({ length: 4 }, (_, i) => ({
      id: `g${i}`,
      label: `Group ${i}`,
      choices: [{ id: "c", label: "Choice" }],
    }));
    const res = await saveMenuItems(BOOTH_ID, [makeItem({ option_groups })], 2);

    expect(res).toEqual({
      success: false,
      error: "Your plan allows up to 3 customization groups per item.",
    });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("rejects a minimum order above the sold-out limit", async () => {
    h.loadEntitlementMock.mockResolvedValue({
      user: { id: "v1" },
      entitlement: ENTITLEMENTS.qkit,
    });
    const res = await saveMenuItems(
      BOOTH_ID,
      [makeItem({ name: "Skewer", stock: 3, minOrderQty: 4 })],
      2,
    );

    expect(res).toEqual({
      success: false,
      error: "Skewer: the minimum order is more than its sold-out limit",
    });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("rejects a minimum order above the booth's per-order limit", async () => {
    h.state.prevResult = {
      data: { menu_items: [], max_items_per_order: 3 },
    };
    const res = await saveMenuItems(
      BOOTH_ID,
      [makeItem({ name: "Skewer", minOrderQty: 4 })],
      2,
    );

    expect(res.success).toBe(false);
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("rejects a minimum order above the 20-per-line cap", async () => {
    const res = await saveMenuItems(
      BOOTH_ID,
      [makeItem({ name: "Skewer", minOrderQty: 21 })],
      2,
    );

    expect(res.success).toBe(false);
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("saves a valid minimum order on any plan", async () => {
    const res = await saveMenuItems(
      BOOTH_ID,
      [makeItem({ minOrderQty: 2 })],
      2,
    );

    expect(res).toEqual({ success: true, revision: 3 });
    const row = h.updateSpy.mock.calls[0]![0] as {
      menu_items: Array<Record<string, unknown>>;
    };
    expect(row.menu_items[0]).toHaveProperty("minOrderQty", 2);
  });

  it("strips per-item stock on a free-plan save", async () => {
    const res = await saveMenuItems(BOOTH_ID, [makeItem({ stock: 10 })], 2);

    expect(res).toEqual({ success: true, revision: 3 });
    expect(h.updateSpy).toHaveBeenCalledTimes(1);
    const row = h.updateSpy.mock.calls[0]![0] as {
      menu_items: Array<Record<string, unknown>>;
    };
    expect(row.menu_items[0]).not.toHaveProperty("stock");
  });

  it("keeps per-item stock on a plan with stock-cap entitlement", async () => {
    h.loadEntitlementMock.mockResolvedValue({
      user: { id: "v1" },
      entitlement: ENTITLEMENTS.qkit,
    });
    const res = await saveMenuItems(BOOTH_ID, [makeItem({ stock: 10 })], 2);

    expect(res).toEqual({ success: true, revision: 3 });
    const row = h.updateSpy.mock.calls[0]![0] as {
      menu_items: Array<Record<string, unknown>>;
    };
    expect(row.menu_items[0]).toHaveProperty("stock", 10);
  });

  it("returns 'Booth not found' when the booth doesn't exist or isn't owned", async () => {
    h.state.prevResult = { data: null };
    const res = await saveMenuItems(BOOTH_ID, [makeItem()], 2);
    expect(res).toEqual({ success: false, error: "Booth not found" });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("returns an error when the update matches no row", async () => {
    h.state.updateResult = { data: null, error: { message: "boom" } };
    const res = await saveMenuItems(BOOTH_ID, [makeItem()], 2);
    expect(res).toEqual({ success: false, error: "Could not save menu" });
  });
});

describe("seedSampleMenu", () => {
  beforeEach(() => {
    h.state.prevResult = { data: { menu_items: [], menu_revision: 4 } };
  });

  it("adds Kopi, Teh and Milo to an empty booth", async () => {
    const res = await seedSampleMenu(BOOTH_ID, 4);

    expect(res.success).toBe(true);
    const row = h.updateSpy.mock.calls[0]![0] as {
      menu_items: Array<{ name: string; price_cents: number }>;
      menu_revision: number;
    };
    expect(row.menu_items.map((i) => [i.name, i.price_cents])).toEqual([
      ["Kopi", 180],
      ["Teh", 180],
      ["Milo", 220],
    ]);
    expect(row.menu_revision).toBe(5);
    expect(h.updateEqSpy).toHaveBeenCalledWith("menu_revision", 4);
    expect(res.success && res.items).toHaveLength(3);
  });

  it("refuses a booth that already has items", async () => {
    h.state.prevResult = {
      data: { menu_items: [{ id: "i1", name: "Coffee" }], menu_revision: 1 },
    };
    const res = await seedSampleMenu(BOOTH_ID, 1);

    expect(res).toEqual({
      success: false,
      error: "This booth already has menu items",
    });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("refuses a second request that lost the revision race", async () => {
    h.state.updateResult = { data: null, error: null };
    const res = await seedSampleMenu(BOOTH_ID, 4);

    expect(res.success).toBe(false);
  });

  it("refuses an unauthenticated caller", async () => {
    h.loadEntitlementMock.mockResolvedValue({
      user: null,
      entitlement: ENTITLEMENTS.free,
    });
    const res = await seedSampleMenu(BOOTH_ID, 4);

    expect(res).toEqual({ success: false, error: "Not authenticated" });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("refuses a plan whose item cap is below three", async () => {
    h.loadEntitlementMock.mockResolvedValue({
      user: { id: "v1" },
      entitlement: { ...ENTITLEMENTS.free, maxMenuItems: 2 },
    });
    const res = await seedSampleMenu(BOOTH_ID, 4);

    expect(res).toEqual({
      success: false,
      error: "Your plan allows up to 2 menu items. Remove some to add more.",
    });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("rejects an invalid booth id", async () => {
    const res = await seedSampleMenu("nope", 4);

    expect(res).toEqual({ success: false, error: "Invalid booth" });
  });

  it("returns 'Booth not found' for a booth the vendor does not own", async () => {
    h.state.prevResult = { data: null };
    const res = await seedSampleMenu(BOOTH_ID, 4);

    expect(res).toEqual({ success: false, error: "Booth not found" });
  });
});

const LIB_GROUP = {
  id: "lib1",
  label: "Sugar",
  choices: [{ id: "n", label: "Normal" }],
};
const staleCopy = {
  id: "g1",
  label: "Sugar",
  choices: [{ id: "old", label: "Old" }],
  shared_id: "lib1",
};

describe("saveMenuItems linked modifier groups", () => {
  it("re-expands linked copies from the stored library", async () => {
    h.state.prevResult = {
      data: {
        menu_items: [],
        modifier_groups: [LIB_GROUP],
        menu_revision: 3,
      },
    };
    const res = await saveMenuItems(
      BOOTH_ID,
      [makeItem({ option_groups: [staleCopy] })],
      3,
    );
    expect(res).toEqual({ success: true, revision: 4 });
    const row = h.updateSpy.mock.calls[0]![0] as {
      menu_items: Array<{ option_groups: unknown[] }>;
    };
    expect(row.menu_items[0]!.option_groups).toEqual([
      { ...LIB_GROUP, id: "g1", shared_id: "lib1" },
    ]);
  });

  it("fails instead of unlinking copies when the stored library is unreadable", async () => {
    h.state.prevResult = {
      data: {
        menu_items: [],
        modifier_groups: [{ nonsense: true }],
        menu_revision: 3,
      },
    };
    const res = await saveMenuItems(
      BOOTH_ID,
      [makeItem({ option_groups: [staleCopy] })],
      3,
    );
    expect(res.success).toBe(false);
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("is guarded by the revision it read and bumps it", async () => {
    h.state.prevResult = {
      data: { menu_items: [], modifier_groups: [], menu_revision: 3 },
    };
    await saveMenuItems(BOOTH_ID, [makeItem()], 3);
    expect(h.updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ menu_revision: 4 }),
    );
    expect(h.updateEqSpy).toHaveBeenCalledWith("menu_revision", 3);
  });

  it("asks the vendor to reload when another save won the race", async () => {
    h.state.prevResult = {
      data: { menu_items: [], modifier_groups: [], menu_revision: 3 },
    };
    h.state.updateResult = { data: null, error: null };
    const res = await saveMenuItems(BOOTH_ID, [makeItem()], 3);
    expect(res).toMatchObject({ error: expect.stringContaining("Reload") });
  });

  it("keeps a copy but drops an unknown shared_id", async () => {
    h.state.prevResult = {
      data: { menu_items: [], modifier_groups: [], menu_revision: 3 },
    };
    await saveMenuItems(
      BOOTH_ID,
      [makeItem({ option_groups: [staleCopy] })],
      3,
    );
    const row = h.updateSpy.mock.calls[0]![0] as {
      menu_items: Array<{ option_groups: Array<Record<string, unknown>> }>;
    };
    expect(row.menu_items[0]!.option_groups[0]).not.toHaveProperty("shared_id");
  });
});

describe("saveModifierGroups", () => {
  const storedItem = makeItem({ option_groups: [staleCopy] });
  beforeEach(() => {
    h.state.prevResult = {
      data: { menu_items: [storedItem], menu_revision: 7 },
    };
  });

  it("rejects an invalid booth id", async () => {
    const res = await saveModifierGroups("nope", [LIB_GROUP], 7);
    expect(res).toEqual({ success: false, error: "Invalid booth" });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("rejects duplicate library labels before any write", async () => {
    const res = await saveModifierGroups(
      BOOTH_ID,
      [LIB_GROUP, { ...LIB_GROUP, id: "lib2", label: " sugar " }],
      7,
    );
    expect(res).toEqual({ success: false, error: "Invalid modifier groups" });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("writes the library and re-expanded items in one update", async () => {
    const edited = { ...LIB_GROUP, choices: [{ id: "z", label: "Zero" }] };
    const res = await saveModifierGroups(BOOTH_ID, [edited], 7);
    expect(res).toEqual({ success: true, revision: 8 });
    expect(h.updateSpy).toHaveBeenCalledTimes(1);
    expect(h.updateSpy).toHaveBeenCalledWith({
      modifier_groups: [edited],
      menu_revision: 8,
      menu_items: [
        {
          ...storedItem,
          option_groups: [{ ...edited, id: "g1", shared_id: "lib1" }],
        },
      ],
    });
    expect(h.updateEqSpy).toHaveBeenCalledWith("menu_revision", 7);
  });

  it("fails when a renamed library group collides with another group on an item", async () => {
    h.state.prevResult = {
      data: {
        menu_items: [
          makeItem({
            option_groups: [
              staleCopy,
              { id: "g2", label: "Ice", choices: LIB_GROUP.choices },
            ],
          }),
        ],
      },
    };
    const res = await saveModifierGroups(
      BOOTH_ID,
      [{ ...LIB_GROUP, label: "ice" }],
      7,
    );
    expect(res.success).toBe(false);
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("applies the plan caps to the expanded items", async () => {
    const groups = Array.from({ length: 4 }, (_, i) => ({
      id: `g${i}`,
      label: `G${i}`,
      choices: LIB_GROUP.choices,
    }));
    h.state.prevResult = {
      data: {
        menu_items: [makeItem({ option_groups: groups })],
        menu_revision: 7,
      },
    };
    const res = await saveModifierGroups(BOOTH_ID, [LIB_GROUP], 7);
    expect(res).toEqual({
      success: false,
      error: "Your plan allows up to 3 customization groups per item.",
    });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("keeps unrelated stored fields untouched", async () => {
    const legacy = {
      id: "i1",
      name: "Legacy",
      stock: 4,
      legacy_flag: true,
      option_groups: [staleCopy],
    };
    h.state.prevResult = { data: { menu_items: [legacy], menu_revision: 7 } };
    await saveModifierGroups(BOOTH_ID, [LIB_GROUP], 7);
    const row = h.updateSpy.mock.calls[0]![0] as {
      menu_items: Array<Record<string, unknown>>;
    };
    expect(row.menu_items[0]).toMatchObject({
      name: "Legacy",
      stock: 4,
      legacy_flag: true,
    });
    expect(row.menu_items[0]).not.toHaveProperty("available");
  });

  it("asks the vendor to reload when another save won the race", async () => {
    h.state.updateResult = { data: null, error: null };
    const res = await saveModifierGroups(BOOTH_ID, [LIB_GROUP], 7);
    expect(res.success).toBe(false);
    expect(res).toMatchObject({ error: expect.stringContaining("Reload") });
  });

  it("returns 'Booth not found' for a foreign booth", async () => {
    h.state.prevResult = { data: null };
    const res = await saveModifierGroups(BOOTH_ID, [LIB_GROUP], 7);
    expect(res).toEqual({ success: false, error: "Booth not found" });
  });
});

describe("saveMenuCategories", () => {
  it("rejects an invalid booth id without any DB calls", async () => {
    const res = await saveMenuCategories("not-a-uuid", [
      { id: "c1", label: "Drinks" },
    ]);
    expect(res).toEqual({ success: false, error: "Invalid booth" });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("rejects malformed category data before any DB write", async () => {
    const res = await saveMenuCategories(BOOTH_ID, [
      { id: "c1", label: "" } as { id: string; label: string },
    ]);
    expect(res).toEqual({ success: false, error: "Invalid categories" });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("writes the category list to booths.menu_categories", async () => {
    const categories = [
      { id: "c1", label: "Drinks" },
      { id: "c2", label: "Snacks" },
    ];
    const res = await saveMenuCategories(BOOTH_ID, categories);

    expect(res).toEqual({ success: true });
    expect(h.updateSpy).toHaveBeenCalledTimes(1);
    expect(h.updateSpy).toHaveBeenCalledWith({ menu_categories: categories });
  });

  it("returns an error when the update matches no row", async () => {
    h.state.updateResult = { data: null, error: null };
    const res = await saveMenuCategories(BOOTH_ID, [
      { id: "c1", label: "Drinks" },
    ]);
    expect(res).toEqual({
      success: false,
      error: "Could not save categories",
    });
  });
});

describe("saveBooth — payment marker", () => {
  const EDIT = "00000000-0000-4000-8000-000000000009";

  function insertedRow() {
    return h.insertSpy.mock.calls[0][0] as Record<string, unknown>;
  }
  function updatedRow() {
    return h.updateSpy.mock.calls[0][0] as Record<string, unknown>;
  }

  it.each([
    ["PayNow", { state: "paynow", name: "Cart" }, { kind: "paynow" }],
    ["a payment link", { state: "link", name: "Pay" }, { kind: "pointer" }],
    ["a QR image", { state: "image", name: "Pay" }, { kind: "pointer" }],
  ] as const)(
    "with the switch on, stores the kind paykit holds for %s",
    async (_, setup, marker) => {
      vendorPaymentSetupMock.mockResolvedValue(setup);

      const res = await saveBooth(makeBooth({ takes_payment: true }));

      expect(res).toEqual({ success: true, boothId: "b-new" });
      expect(vendorPaymentSetupMock).toHaveBeenCalledWith("v1");
      expect(insertedRow().payment).toEqual(marker);
    },
  );

  it("with the switch off, stores no payment and does not ask paykit", async () => {
    const res = await saveBooth(makeBooth({ takes_payment: false }));

    expect(res.success).toBe(true);
    expect(vendorPaymentSetupMock).not.toHaveBeenCalled();
    expect(insertedRow().payment).toBeNull();
  });

  it("with the switch on and nothing on file in paykit, stores no payment", async () => {
    vendorPaymentSetupMock.mockResolvedValue({ state: "none" });

    await saveBooth(makeBooth({ boothId: EDIT, takes_payment: true }));

    expect(updatedRow().payment).toBeNull();
  });

  it("replaces a stored kind that paykit no longer holds", async () => {
    h.state.prevResult = { data: { image_url: null, menu_items: [] } };
    vendorPaymentSetupMock.mockResolvedValue({ state: "link", name: "Pay" });

    await saveBooth(makeBooth({ boothId: EDIT, takes_payment: true }));

    expect(updatedRow().payment).toEqual({ kind: "pointer" });
  });

  it("keeps the stored marker and still saves the booth when paykit cannot be reached", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vendorPaymentSetupMock.mockResolvedValue({ state: "unreachable" });

    const res = await saveBooth(
      makeBooth({ boothId: EDIT, name: "Renamed", takes_payment: true }),
    );

    expect(res).toEqual({ success: true, boothId: "b-edit" });
    const row = updatedRow();
    expect(row.name).toBe("Renamed");
    expect(row).not.toHaveProperty("payment");
    logged.mockRestore();
  });

  it("creates a booth with no marker of its own when paykit cannot be reached", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vendorPaymentSetupMock.mockResolvedValue({ state: "unreachable" });

    const res = await saveBooth(makeBooth({ takes_payment: true }));

    expect(res).toEqual({ success: true, boothId: "b-new" });
    expect(insertedRow()).not.toHaveProperty("payment");
    logged.mockRestore();
  });

  it("stores nothing a caller sends in place of the switch", async () => {
    const forged = {
      ...makeBooth(),
      payment: { kind: "paynow", payee_name: "Someone else" },
    } as BoothFormInput;

    await saveBooth(forged);

    expect(vendorPaymentSetupMock).not.toHaveBeenCalled();
    expect(insertedRow().payment).toBeNull();
  });
});

describe("saveBooth — unsaved upload cleanup", () => {
  const PUBLIC = "https://abc.supabase.co/storage/v1/object/public";
  const BANNER = `${PUBLIC}/booth-images/v1/banner.webp`;

  it("deletes nothing when the save succeeds", async () => {
    const res = await saveBooth(makeBooth({ image_url: BANNER }), [BANNER]);
    expect(res.success).toBe(true);
    expect(h.removeSpy).not.toHaveBeenCalled();
  });

  it("deletes the fresh upload when the booth write fails", async () => {
    h.state.insertResult = { data: null, error: { message: "boom" } };
    const res = await saveBooth(makeBooth({ image_url: BANNER }), [BANNER]);
    expect(res.success).toBe(false);
    expect(h.removeSpy).toHaveBeenCalledWith("booth-images", [
      "v1/banner.webp",
    ]);
  });

  it("deletes fresh uploads when validation fails", async () => {
    const res = await saveBooth(makeBooth({ name: "" }), [BANNER]);
    expect(res.success).toBe(false);
    expect(h.removeSpy).toHaveBeenCalledWith("booth-images", [
      "v1/banner.webp",
    ]);
  });

  it("never deletes outside the vendor's own booth-images folder", async () => {
    h.state.insertResult = { data: null, error: { message: "boom" } };
    await saveBooth(makeBooth(), [
      `${PUBLIC}/booth-images/v2/theirs.webp`,
      `${PUBLIC}/vendor-images/v1/other-bucket.webp`,
      "https://example.com/x.webp",
    ]);
    expect(h.removeSpy).not.toHaveBeenCalled();
  });

  it("ignores a malformed fresh-upload list", async () => {
    h.state.insertResult = { data: null, error: { message: "boom" } };
    await saveBooth(makeBooth(), "not-a-list" as unknown as string[]);
    expect(h.removeSpy).not.toHaveBeenCalled();
  });
});

describe("saveBooth — requires_arrival_confirm", () => {
  it("passes the arrival-confirm flag through to the stored row", async () => {
    await saveBooth(makeBooth({ requires_arrival_confirm: true }));
    expect(h.insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ requires_arrival_confirm: true }),
    );
  });

  it("defaults to false when omitted", async () => {
    await saveBooth(makeBooth());
    expect(h.insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ requires_arrival_confirm: false }),
    );
  });
});

describe("saveBooth — self-checkout pickup", () => {
  it("persists pickup_scan_enabled on the booth row", async () => {
    await saveBooth(makeBooth({ pickup_scan_enabled: true }));
    expect(h.insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ pickup_scan_enabled: true }),
    );
  });
});

describe("saveBooth — printkit location registration", () => {
  const lapse = () =>
    h.loadEntitlementMock.mockResolvedValue({
      user: { id: "v1" },
      entitlement: ENTITLEMENTS.free,
    });
  beforeEach(() => {
    h.loadEntitlementMock.mockResolvedValue({
      user: { id: "v1" },
      entitlement: ENTITLEMENTS.qkit,
    });
  });

  it("lets a lapsed plan turn printing off", async () => {
    lapse();
    await saveBooth(makeBooth({ print_enabled: false }));
    expect(h.insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ print_enabled: false }),
    );
  });

  it("does not create a printing booth without the plan", async () => {
    lapse();
    await saveBooth(makeBooth({ print_enabled: true }));
    expect(h.insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ print_enabled: false }),
    );
  });

  it("leaves the stored switch alone when a lapsed plan saves it on", async () => {
    lapse();
    await saveBooth(makeBooth({ boothId: BOOTH_ID, print_enabled: true }));
    expect(h.updateSpy.mock.calls[0]?.[0]).not.toHaveProperty("print_enabled");
    expect(registerPrintLocationMock).not.toHaveBeenCalled();
  });

  it("persists print_enabled on the row", async () => {
    await saveBooth(makeBooth({ print_enabled: true }));
    expect(h.insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ print_enabled: true }),
    );
  });

  it("registers the location as active when print_enabled is true", async () => {
    const res = await saveBooth(
      makeBooth({ name: "Kopitiam Cart", print_enabled: true }),
    );

    expect(res).toEqual({ success: true, boothId: "b-new" });
    expect(registerPrintLocationMock).toHaveBeenCalledWith({
      vendorId: "v1",
      sourceRef: "b-new",
      label: "Kopitiam Cart",
      active: true,
    });
  });

  it("registers the location as inactive when print_enabled is false", async () => {
    const res = await saveBooth(
      makeBooth({ name: "Kopitiam Cart", print_enabled: false }),
    );

    expect(res).toEqual({ success: true, boothId: "b-new" });
    expect(registerPrintLocationMock).toHaveBeenCalledWith({
      vendorId: "v1",
      sourceRef: "b-new",
      label: "Kopitiam Cart",
      active: false,
    });
  });

  it("never fails the save when registerPrintLocation rejects", async () => {
    registerPrintLocationMock.mockRejectedValue(new Error("network down"));

    const res = await saveBooth(makeBooth({ print_enabled: true }));

    expect(res).toEqual({ success: true, boothId: "b-new" });
  });

  it("never fails the save when registerPrintLocation returns ok:false", async () => {
    registerPrintLocationMock.mockResolvedValue({
      ok: false,
      status: 500,
      error: "printkit unreachable",
    });

    const res = await saveBooth(makeBooth({ print_enabled: true }));

    expect(res).toEqual({ success: true, boothId: "b-new" });
  });

  it("stores nothing from printkit's answer on the booth row", async () => {
    registerPrintLocationMock.mockResolvedValue({
      ok: true,
      data: { id: "loc-42" },
    });

    const res = await saveBooth(
      makeBooth({ boothId: BOOTH_ID, print_enabled: true }),
    );

    expect(res).toEqual({ success: true, boothId: "b-edit" });
    expect(registerPrintLocationMock).toHaveBeenCalled();
    expect(h.updateSpy).toHaveBeenCalledTimes(1);
    expect(h.updateSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ printkit_location_id: expect.anything() }),
    );
  });

  it.each([null, 500, 503])(
    "retries once after status %s and logs nothing when it succeeds",
    async (status) => {
      registerPrintLocationMock.mockResolvedValueOnce({
        ok: false,
        status,
        error: "boom",
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});

      await saveBooth(makeBooth({ print_enabled: true }));

      expect(registerPrintLocationMock).toHaveBeenCalledTimes(2);
      expect(registerPrintLocationMock.mock.calls[1]).toEqual(
        registerPrintLocationMock.mock.calls[0],
      );
      expect(logged).not.toHaveBeenCalled();
      logged.mockRestore();
    },
  );

  it("logs once and still succeeds when both attempts fail", async () => {
    registerPrintLocationMock.mockResolvedValue({
      ok: false,
      status: 500,
      error: "boom",
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await saveBooth(makeBooth({ print_enabled: true }));

    expect(res).toMatchObject({ success: true });
    expect(registerPrintLocationMock).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });

  it("does not retry a 4xx", async () => {
    registerPrintLocationMock.mockResolvedValue({
      ok: false,
      status: 403,
      error: "Forbidden",
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await saveBooth(makeBooth({ print_enabled: true }));

    expect(registerPrintLocationMock).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });
});

describe("deleteBooth — printkit location deregistration", () => {
  beforeEach(() => {
    h.state.prevResult = {
      data: { name: "Kopitiam Cart", image_url: null, menu_items: [] },
    };
  });

  it("deregisters the printkit location (active:false) after a successful delete", async () => {
    const res = await deleteBooth(BOOTH_ID);

    expect(res).toEqual({ success: true });
    expect(registerPrintLocationMock).toHaveBeenCalledWith({
      vendorId: "v1",
      sourceRef: BOOTH_ID,
      label: "Kopitiam Cart",
      active: false,
    });
  });

  it("never fails the delete when registerPrintLocation rejects", async () => {
    registerPrintLocationMock.mockRejectedValue(new Error("network down"));

    const res = await deleteBooth(BOOTH_ID);

    expect(res).toEqual({ success: true });
  });

  it("never fails the delete when registerPrintLocation returns ok:false", async () => {
    registerPrintLocationMock.mockResolvedValue({
      ok: false,
      status: 500,
      error: "printkit unreachable",
    });

    const res = await deleteBooth(BOOTH_ID);

    expect(res).toEqual({ success: true });
  });

  it.each([null, 500, 503])(
    "retries once after status %s and logs nothing when it succeeds",
    async (status) => {
      registerPrintLocationMock.mockResolvedValueOnce({
        ok: false,
        status,
        error: "boom",
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});

      await deleteBooth(BOOTH_ID);

      expect(registerPrintLocationMock).toHaveBeenCalledTimes(2);
      expect(registerPrintLocationMock.mock.calls[1]).toEqual(
        registerPrintLocationMock.mock.calls[0],
      );
      expect(logged).not.toHaveBeenCalled();
      logged.mockRestore();
    },
  );

  it("logs once and still succeeds when both attempts fail", async () => {
    registerPrintLocationMock.mockResolvedValue({
      ok: false,
      status: 500,
      error: "boom",
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await deleteBooth(BOOTH_ID);

    expect(res).toMatchObject({ success: true });
    expect(registerPrintLocationMock).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });

  it("does not retry a 4xx", async () => {
    registerPrintLocationMock.mockResolvedValue({
      ok: false,
      status: 403,
      error: "Forbidden",
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await deleteBooth(BOOTH_ID);

    expect(registerPrintLocationMock).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });
});

describe("toggleBoothActive", () => {
  it("preserves a completed deletion when storage cleanup throws", async () => {
    h.state.prevResult = {
      data: {
        name: "Cart",
        image_url:
          "https://project.supabase.co/storage/v1/object/public/booth-images/v1/banner.webp",
        menu_items: [],
      },
    };
    h.removeSpy.mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    const result = await deleteBooth(BOOTH_ID);
    expect(h.removeSpy).toHaveBeenCalled();
    expect(result.success).toBe(true);
  });
  it("rejects a truthy non-boolean before checking entitlement or writing", async () => {
    h.loadEntitlementMock.mockClear();
    const result = await toggleBoothActive(
      BOOTH_ID,
      "false" as unknown as boolean,
    );
    expect(result.success).toBe(false);
    expect(h.loadEntitlementMock).not.toHaveBeenCalled();
    expect(h.updateSpy).not.toHaveBeenCalled();
  });
  it("rejects an invalid booth id without any DB calls", async () => {
    const res = await toggleBoothActive("not-a-uuid", true);
    expect(res).toEqual({ success: false, error: "Invalid booth" });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("always allows turning off, no active-cap check", async () => {
    h.state.count = 5; // would fail the cap if it were checked
    const res = await toggleBoothActive(BOOTH_ID, false);

    expect(res).toEqual({ success: true });
    expect(h.updateSpy).toHaveBeenCalledWith({ is_active: false });
  });

  it("rejects turning on when the active-booth cap is already reached", async () => {
    h.state.count = 1; // one OTHER active booth, free plan caps at 1
    const res = await toggleBoothActive(BOOTH_ID, true);

    expect(res).toEqual({
      success: false,
      error:
        "Your plan serves 1 open booth at a time. Pause another booth first.",
    });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("fails closed when the active-booth count cannot be read", async () => {
    h.state.countError = { message: "boom" };
    const res = await toggleBoothActive(BOOTH_ID, true);

    expect(res).toEqual({
      success: false,
      error: "We couldn't check your open booths. Please try again.",
    });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("allows turning on when under the active-booth cap, excluding itself via neq", async () => {
    h.state.count = 0;
    const res = await toggleBoothActive(BOOTH_ID, true);

    expect(res).toEqual({ success: true });
    expect(h.neqSpy).toHaveBeenCalledWith("id", BOOTH_ID);
    expect(h.updateSpy).toHaveBeenCalledWith({ is_active: true });
  });
});

describe("saving from a stale editor", () => {
  const conflict = { success: false, error: MENU_CONFLICT_ERROR };

  beforeEach(() => {
    // The board marked the item sold out after the editor loaded revision 4.
    h.state.prevResult = {
      data: {
        menu_items: [makeItem({ available: false })],
        modifier_groups: [],
        menu_revision: 5,
      },
    };
  });

  it("writes no items, so the item stays sold out", async () => {
    expect(await saveMenuItems(BOOTH_ID, [makeItem()], 4)).toEqual(conflict);
    expect(h.updateSpy).not.toHaveBeenCalled();
    expect(h.removeSpy).not.toHaveBeenCalled();
  });

  it("writes no reusable groups", async () => {
    expect(await saveModifierGroups(BOOTH_ID, [], 4)).toEqual(conflict);
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("writes no sample menu", async () => {
    expect(await seedSampleMenu(BOOTH_ID, 4)).toEqual(conflict);
    expect(h.updateSpy).not.toHaveBeenCalled();
  });

  it("returns the new revision, which the next save is accepted with", async () => {
    const first = await saveMenuItems(BOOTH_ID, [makeItem()], 5);
    expect(first).toEqual({ success: true, revision: 6 });
    h.state.prevResult = { data: { menu_items: [], menu_revision: 6 } };
    expect(await saveMenuItems(BOOTH_ID, [makeItem()], 6)).toEqual({
      success: true,
      revision: 7,
    });
  });
});

describe("saveMenuItems invalid item message", () => {
  it.each([
    [{ name: "" }, "Item 3: add a name"],
    [{ price_cents: -1 }, "Item 3 (Coffee): enter a valid price"],
    [{ name: "a".repeat(101) }, "Item 3: shorten the name to 100 characters"],
  ])("names the item and the problem for %o", async (bad, error) => {
    const items = [makeItem(), makeItem({ id: "i2" }), makeItem(bad)];
    expect(await saveMenuItems(BOOTH_ID, items, 0)).toMatchObject({
      success: false,
      error,
      invalidItem: { index: 2 },
    });
    expect(h.updateSpy).not.toHaveBeenCalled();
  });
});

describe("saveBooth open state", () => {
  const edit = (over: Partial<BoothFormInput> = {}) => {
    const { is_active: _isActive, ...booth } = makeBooth();
    return { ...booth, boothId: BOOTH_ID, ...over };
  };

  beforeEach(() => {
    h.state.count = 1;
  });

  it("saves a name while over the cap without touching is_active", async () => {
    expect((await saveBooth(edit({ name: "New name" }))).success).toBe(true);
    const row = h.updateSpy.mock.calls[0]![0] as Record<string, unknown>;
    expect(row).toHaveProperty("name", "New name");
    expect(row).not.toHaveProperty("is_active");
  });

  it("does not check the cap for a booth that is already open", async () => {
    h.state.prevResult = { data: { is_active: true } };
    expect((await saveBooth(edit({ is_active: true }))).success).toBe(true);
    expect(h.neqSpy).not.toHaveBeenCalled();
  });

  it("checks the cap when a closed booth is opened", async () => {
    h.state.prevResult = { data: { is_active: false } };
    expect((await saveBooth(edit({ is_active: true }))).success).toBe(false);
    expect(h.updateSpy).not.toHaveBeenCalled();
  });
});

describe("saveBooth arrival method", () => {
  const MISSING = {
    code: "PGRST204",
    message:
      "Could not find the 'arrival_confirm_method' column of 'booths' in the schema cache",
  };

  // The column is missing: a write that names it fails, one that does not works.
  function withoutColumn() {
    h.state.updateResult = { data: null, error: MISSING };
    h.updateSpy.mockImplementation((row: Record<string, unknown>) => {
      if (!("arrival_confirm_method" in row))
        h.state.updateResult = { data: { id: BOOTH_ID }, error: null };
    });
  }

  const save = (method: "tap" | "qr_scan") =>
    saveBooth(makeBooth({ boothId: BOOTH_ID, arrival_confirm_method: method }));

  it("writes the chosen method", async () => {
    await expect(save("qr_scan")).resolves.toEqual({
      success: true,
      boothId: "b-edit",
    });
    expect(h.updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ arrival_confirm_method: "qr_scan" }),
    );
  });

  it("leaves the stored method alone when none is sent", async () => {
    await saveBooth(makeBooth({ boothId: BOOTH_ID }));
    expect(h.updateSpy.mock.calls[0]?.[0]).toHaveProperty(
      "arrival_confirm_method",
      undefined,
    );
  });

  it("saves the rest without the column, and says the scan was not saved", async () => {
    withoutColumn();
    await expect(save("qr_scan")).resolves.toEqual({
      success: true,
      boothId: BOOTH_ID,
      scanNotSaved: true,
    });
    expect(h.updateSpy).toHaveBeenCalledTimes(2);
  });

  it("saves quietly without the column on tap", async () => {
    withoutColumn();
    await expect(save("tap")).resolves.toEqual({
      success: true,
      boothId: BOOTH_ID,
    });
  });
});
