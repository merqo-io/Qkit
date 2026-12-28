import { beforeEach, describe, expect, it, vi } from "vitest";
import { listActivity } from "./admin-activity";

const VENDOR = "00000000-0000-4000-8000-000000000001";
const ORDER = "00000000-0000-4000-8000-0000000000aa";
const STAFF = "00000000-0000-4000-8000-0000000000ee";

type Result = {
  data: unknown;
  error: { code?: string; message: string } | null;
  count?: number;
};

const { calls, results, names, getUserById } = vi.hoisted(() => ({
  calls: [] as { table: string; method: string; args: unknown[] }[],
  results: {} as Record<string, unknown[]>,
  names: vi.fn(),
  getUserById: vi.fn(),
}));

/** Records every builder call; each await takes the table's next result. */
function builder(table: string) {
  const chain: Record<string, unknown> = {};
  for (const method of [
    "select",
    "or",
    "eq",
    "gte",
    "lt",
    "in",
    "order",
    "range",
  ]) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ table, method, args });
      return chain;
    };
  }
  chain.then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve(
      results[table]?.shift() ?? { data: [], error: null, count: 0 },
    ).then(resolve);
  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: async () => ({
    from: builder,
    auth: { admin: { getUserById } },
  }),
}));
vi.mock("@/lib/admin/vendor-names", () => ({ vendorStallNames: names }));

const state = {
  action: null,
  from: null,
  to: null,
  page: 1,
} as const;

const answer = (table: string, ...next: Result[]) => {
  results[table] = next;
};
const made = (table: string, method: string) =>
  calls
    .filter((c) => c.table === table && c.method === method)
    .map((c) => c.args);
const row = (over: Record<string, unknown>) => ({
  id: "row-1",
  admin_id: STAFF,
  action: "qkit.banner.set",
  target_id: null,
  detail: {},
  created_at: "2026-12-27T00:00:00Z",
  ...over,
});
const one = async (over: Record<string, unknown>) => {
  answer("admin_audit", { data: [row(over)], error: null, count: 1 });
  const result = await listActivity(state);
  return result!.rows[0]!;
};

beforeEach(() => {
  calls.length = 0;
  for (const key of Object.keys(results)) delete results[key];
  names
    .mockReset()
    .mockImplementation(
      async (_client: unknown, ids: string[]) =>
        new Map(ids.map((id) => [id, "Coffee stall"])),
    );
  getUserById.mockReset().mockResolvedValue({
    data: { user: { email: "staff@example.test" } },
    error: null,
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("listActivity filters and paging", () => {
  it("filters by action and Singapore dates and pages in a stable order", async () => {
    await listActivity({
      action: "set_banner",
      from: "2026-12-01",
      to: "2026-12-02",
      page: 3,
    });
    expect(made("admin_audit", "eq")).toEqual([["action", "set_banner"]]);
    expect(made("admin_audit", "gte")).toEqual([
      ["created_at", "2026-11-30T16:00:00.000Z"],
    ]);
    expect(made("admin_audit", "lt")).toEqual([
      ["created_at", "2026-12-02T16:00:00.000Z"],
    ]);
    expect(made("admin_audit", "order")).toEqual([
      ["created_at", { ascending: false }],
      ["id", { ascending: false }],
    ]);
    expect(made("admin_audit", "range")).toEqual([[50, 74]]);
  });

  it("reports the total for a page past the end", async () => {
    answer(
      "admin_audit",
      { data: null, error: { code: "PGRST103", message: "range" } },
      { data: null, error: null, count: 4 },
    );
    expect(await listActivity({ ...state, page: 9 })).toEqual({
      rows: [],
      total: 4,
    });
  });

  it("is null, not empty, when the read fails", async () => {
    answer("admin_audit", { data: null, error: { message: "down" } });
    expect(await listActivity(state)).toBeNull();
  });

  it("is null when a name lookup fails", async () => {
    answer("admin_audit", {
      data: [row({ action: "qkit.vendor.showcase", target_id: VENDOR })],
      error: null,
      count: 1,
    });
    answer("vendors", { data: null, error: { message: "down" } });
    expect(await listActivity(state)).toBeNull();
  });
});

describe("listActivity vendor scope", () => {
  const written = [
    "advance_order_status",
    "revert_order_advance",
    "restore_completed_order",
    "cancel_order",
    "no_show_order",
    "confirm_order_payment",
    "decline_order_payment",
    "confirm_payment_and_start",
    "merqo_vendor_provision",
  ];

  it("takes rows about the vendor or written by them as a vendor", async () => {
    answer("vendors", { data: [{ id: VENDOR }], error: null });
    const result = await listActivity({ ...state, vendor: VENDOR });
    expect(made("admin_audit", "or")).toEqual([
      [
        `target_id.eq.${VENDOR},and(admin_id.eq.${VENDOR},action.in.(${written.join(",")}))`,
      ],
    ]);
    expect(result?.vendorName).toBe("Coffee stall");
  });

  it("leaves out the staff actions of someone who is also a vendor", async () => {
    await listActivity({ ...state, vendor: VENDOR });
    const [filter] = made("admin_audit", "or")[0] as [string];
    const parts =
      /^target_id\.eq\.(.+?),and\(admin_id\.eq\.(.+?),action\.in\.\((.+)\)\)$/.exec(
        filter,
      )!;
    const [, target, actor, actions] = parts;
    const matches = (action: string, target_id: string | null) =>
      target_id === target ||
      (actor === VENDOR && actions!.split(",").includes(action));

    // Every row here has the vendor as `admin_id`.
    expect(matches("qkit.banner.set", null)).toBe(false);
    expect(matches("qkit.support.resolve", STAFF)).toBe(false);
    expect(matches("qkit.vendor.showcase", STAFF)).toBe(false);
    expect(matches("cancel_order", ORDER)).toBe(true);
    expect(matches("qkit.vendor.showcase", VENDOR)).toBe(true);
  });

  it("does not look up a name for an id that is no vendor", async () => {
    const result = await listActivity({ ...state, vendor: VENDOR });
    expect(result?.vendorName).toBeNull();
    expect(names).toHaveBeenCalledWith(expect.anything(), []);
  });

  it.each(["nope", "!unrecognised", `${VENDOR},id.not.is.null`])(
    "gives an empty log for the vendor %s",
    async (vendor) => {
      expect(await listActivity({ ...state, vendor })).toEqual({
        rows: [],
        total: 0,
        vendorName: null,
      });
      expect(calls).toEqual([]);
    },
  );
});

describe("listActivity entries", () => {
  it("names and links a vendor that exists", async () => {
    answer("vendors", { data: [{ id: VENDOR }], error: null });
    const entry = await one({
      action: "qkit.vendor.showcase",
      target_id: VENDOR,
      detail: { showcase_on_landing: true },
    });
    expect(entry).toMatchObject({
      actor: "staff@example.test",
      target: "Coffee stall",
      targetHref: `/admin/vendors/${VENDOR}`,
      detail: "Shown on the landing page",
    });
  });

  it("does not link a vendor that is gone", async () => {
    const entry = await one({
      action: "grant_pass",
      target_id: VENDOR,
      detail: { days: 3, amount_cents: 500, note: "call Mei 91234567" },
    });
    expect(entry.target).toBe(VENDOR);
    expect(entry.targetHref).toBeUndefined();
    expect(entry.detail).toBe("Days: 3, Amount: S$5.00");
  });

  it("links an order action to its order, without customer details", async () => {
    answer("orders", {
      data: [{ id: ORDER, order_number: 12 }],
      error: null,
    });
    const entry = await one({
      action: "advance_order_status",
      admin_id: VENDOR,
      target_id: ORDER,
      detail: {
        from: "preparing",
        to: "ready",
        customer_phone: "91234567",
        customer_name: "Mei",
      },
    });
    expect(entry).toMatchObject({
      target: "Order #12",
      targetHref: `/admin/orders/${ORDER}`,
      detail: "From preparing to ready",
    });
    expect(JSON.stringify(entry)).not.toMatch(/91234567|Mei/);
  });

  it("drops detail values outside the allowlist", async () => {
    const entry = await one({
      action: "cancel_order",
      target_id: "not-an-id",
      detail: { from: "91234567" },
    });
    expect(entry.detail).toBeUndefined();
    expect(entry.targetHref).toBeUndefined();
    expect(made("orders", "in")).toEqual([]);
  });

  it("shows the banner change and no target", async () => {
    const entry = await one({
      detail: { banner_enabled: false, banner_message: "Back soon" },
    });
    expect(entry.target).toBeNull();
    expect(entry.detail).toBe("Banner off, Message: Back soon");
  });

  it("marks merqo's own rows", async () => {
    const entry = await one({
      action: "merqo_vendor_provision",
      admin_id: VENDOR,
      target_id: VENDOR,
      detail: { actor: "merqo_system", already_existed: false },
    });
    expect(entry.actor).toBe("merqo (system)");
    expect(entry.detail).toBe("Already set up: no");
  });

  it("falls back to the id when the account has no email", async () => {
    getUserById.mockResolvedValue({
      data: { user: null },
      error: { code: "user_not_found", message: "gone" },
    });
    expect((await one({})).actor).toBe(STAFF);
  });
});
