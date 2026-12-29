import { beforeEach, describe, expect, it, vi } from "vitest";
import { listVendors, loadVendor } from "./admin-vendors";

type Row = Record<string, unknown>;

const { db, failing, activity } = vi.hoisted(() => ({
  db: {} as Record<string, Record<string, unknown>[]>,
  failing: new Set<string>(),
  activity: vi.fn(),
}));

// Read methods only, so any write or RPC throws. Caps each answer at 1,000
// rows, as the API does.
function builder(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let span: [number, number] = [0, 999];
  const run = () => {
    if (failing.has(table)) return { data: null, error: { message: "down" } };
    const rows = (db[table] ?? []).filter((r) => filters.every((f) => f(r)));
    return { data: rows.slice(span[0], span[1] + 1), error: null };
  };
  const chain = {
    select: () => chain,
    order: () => chain,
    eq: (column: string, value: unknown) => {
      filters.push((r) => r[column] === undefined || r[column] === value);
      return chain;
    },
    in: (column: string, values: unknown[]) => {
      filters.push((r) => values.includes(r[column]));
      return chain;
    },
    range: (from: number, to: number) => {
      span = [from, Math.min(to, from + 999)];
      return chain;
    },
    maybeSingle: async () => {
      const { data, error } = run();
      return { data: data?.[0] ?? null, error };
    },
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve(run()).then(resolve),
  };
  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ from: builder }),
  createServiceClient: async () => ({ schema: () => ({ from: builder }) }),
}));
vi.mock("@/lib/admin-activity", async (original) => ({
  ...(await original<typeof import("@/lib/admin-activity")>()),
  listActivity: activity,
}));

const NOW = Date.parse("2026-12-28T00:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const state = { q: "", status: null, page: 1, filters: {} } as const;

beforeEach(() => {
  for (const key of Object.keys(db)) delete db[key];
  failing.clear();
  activity.mockReset().mockResolvedValue({ rows: [], total: 0 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("listVendors", () => {
  beforeEach(() => {
    db.vendors = [
      { id: uuid(1), created_at: ago(1) },
      { id: uuid(2), created_at: ago(30) },
      { id: uuid(3), created_at: ago(2) },
    ];
    db.vendor_profile = [
      { vendor_id: uuid(1), stall_name: "Kopi Cart" },
      { vendor_id: uuid(2), stall_name: "Tea, (Stall)" },
    ];
    db.support_messages = [{ user_id: uuid(2) }];
  });

  it("puts vendors needing attention first, then the newest signup", async () => {
    const result = await listVendors(state, NOW);
    expect(result.rows.map((r) => [r.name, r.status])).toEqual([
      ["Tea, (Stall)", "attention"],
      ["Kopi Cart", "new"],
      ["Unknown vendor", "new"],
    ]);
    expect(result.fleet).toMatchObject({ total: 3, atRisk: 1, new7d: 2 });
  });

  it.each([
    ["kopi", [uuid(1)]],
    [", (stall)", [uuid(2)]],
    [uuid(3), [uuid(3)]],
    ["unknown", []],
    ["%", []],
  ])("searches stall name and vendor ID for %s", async (q, ids) => {
    const result = await listVendors({ ...state, q }, NOW);
    expect(result.rows.map((r) => r.id)).toEqual(ids);
  });

  it("filters by status while the fleet figures stay whole", async () => {
    const result = await listVendors({ ...state, status: "attention" }, NOW);
    expect(result.rows.map((r) => r.id)).toEqual([uuid(2)]);
    expect(result.total).toBe(1);
    expect(result.fleet.total).toBe(3);
  });

  it("counts every vendor, order and open message past 1,000", async () => {
    db.vendors = Array.from({ length: 1100 }, (_, i) => ({
      id: uuid(i + 1),
      created_at: ago(1),
    }));
    db.vendor_profile = [{ vendor_id: uuid(1100), stall_name: "Last Stall" }];
    db.booths = [{ id: "b", vendor_id: uuid(1100), created_at: ago(1) }];
    db.orders = Array.from({ length: 2500 }, () => ({
      booth_id: "b",
      status: "completed",
      created_at: ago(1),
    }));
    db.support_messages = db.vendors.slice(0, 1050).map((v) => ({
      user_id: v.id,
    }));

    const last = await listVendors({ ...state, q: "last stall" }, NOW);
    expect(last.rows[0]).toMatchObject({ orders7d: 2500, boothCount: 1 });
    expect(last.fleet).toMatchObject({ total: 1100, atRisk: 1050 });

    const page = await listVendors({ ...state, page: 44 }, NOW);
    expect(page.total).toBe(1100);
    expect(page.rows).toHaveLength(25);
  });

  it.each([
    "vendors",
    "vendor_entitlements",
    "booths",
    "orders",
    "support_messages",
    "vendor_profile",
  ])("throws rather than listing less when %s fails", async (table) => {
    failing.add(table);
    await expect(listVendors(state, NOW)).rejects.toThrow();
  });
});

describe("loadVendor", () => {
  const ID = uuid(1);
  beforeEach(() => {
    db.vendors = [{ id: ID, created_at: ago(10), showcase_on_landing: true }];
  });

  it("is undefined for an invalid or unknown id", async () => {
    expect(await loadVendor("nope", NOW)).toBeUndefined();
    expect(await loadVendor(uuid(9), NOW)).toBeUndefined();
    expect(activity).not.toHaveBeenCalled();
  });

  it("finds the stall name for an ID written in capitals", async () => {
    const id = "abcdef00-0000-4000-8000-00000000000a";
    db.vendors = [{ id, created_at: ago(10) }];
    db.vendor_profile = [{ vendor_id: id, stall_name: "Kopi Cart" }];
    const vendor = await loadVendor(id.toUpperCase(), NOW);
    expect(vendor).toMatchObject({ id, name: "Kopi Cart" });
    expect(activity).toHaveBeenCalledWith(
      expect.objectContaining({ vendor: id }),
    );
  });

  it("lists every concern that applies, not only the winning status", async () => {
    db.support_messages = [{ user_id: ID, status: "open" }];
    db.vendor_entitlements = [
      {
        vendor_id: ID,
        tier: "free",
        founder: false,
        stats_window: "24h",
        event_pass_starts_at: ago(1),
        event_pass_ends_at: ago(-1),
        valid_until: null,
      },
    ];
    const vendor = await loadVendor(ID, NOW);
    expect(vendor).toMatchObject({
      status: "attention",
      concerns: ["attention", "expiring", "stuck"],
    });
  });

  it("reads a vendor with no profile without creating one", async () => {
    const vendor = await loadVendor(ID, NOW);
    expect(vendor).toMatchObject({ name: "Unknown vendor", showcased: true });
    expect(activity).toHaveBeenCalledWith(
      expect.objectContaining({ vendor: ID, page: 1 }),
    );
  });

  it("shows the newest ten activity rows without the vendor's email", async () => {
    const entry = (i: number, action: string, actor: string) => ({
      id: String(i),
      action,
      actor,
    });
    activity.mockResolvedValue({
      rows: [
        entry(0, "cancel_order", "vendor@example.test"),
        entry(1, "merqo_vendor_provision", "merqo (system)"),
        entry(2, "qkit.vendor.showcase", "staff@example.test"),
        ...Array.from({ length: 12 }, (_, i) => entry(i + 3, "set_banner", "")),
      ],
      total: 15,
    });
    const vendor = await loadVendor(ID, NOW);
    expect(vendor!.activity!).toHaveLength(10);
    expect(vendor!.activity!.slice(0, 3).map((e) => e.actor)).toEqual([
      "Vendor",
      "merqo (system)",
      "staff@example.test",
    ]);
  });

  it("reads orders of every booth, past one batch and 1,000 rows", async () => {
    db.booths = Array.from({ length: 150 }, (_, i) => ({
      id: `b${i}`,
      vendor_id: ID,
      name: `Booth ${i}`,
      created_at: ago(5),
    }));
    db.orders = Array.from({ length: 1200 }, (_, i) => ({
      id: `o${i}`,
      booth_id: "b149",
      status: "completed",
      total_cents: 100,
      created_at: ago(1),
    }));
    const vendor = await loadVendor(ID, NOW);
    expect(vendor).toMatchObject({ orderCount: 1200, revenueCents: 120_000 });
    expect(vendor!.recentOrders).toHaveLength(10);
  });

  it.each([
    "vendors",
    "vendor_entitlements",
    "booths",
    "support_messages",
    "vendor_profile",
  ])("throws when %s cannot be read", async (table) => {
    failing.add(table);
    await expect(loadVendor(ID, NOW)).rejects.toThrow();
  });

  it("keeps the vendor, with no activity list, when only activity cannot be read", async () => {
    activity.mockResolvedValue(null);
    const vendor = await loadVendor(ID, NOW);
    expect(vendor).toMatchObject({ id: ID, activity: null });
  });
});
