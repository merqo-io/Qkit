import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { z } from "zod";

// Local copy of merqo's vendorMetricsPayloadSchema (src/lib/vendor-metrics-schema.ts there).
const contract = z.object({
  product: z.literal("qkit"),
  generated_at: z.iso.datetime(),
  metrics: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        value: z.string(),
        hint: z.string().optional(),
      }),
    )
    .max(8),
  overview: z
    .strictObject({
      sales: z.strictObject({
        today: z.strictObject({ cents: z.int(), count: z.int() }),
        yesterday: z.strictObject({ cents: z.int(), count: z.int() }),
        week: z.strictObject({ cents: z.int(), count: z.int() }).nullable(),
      }),
      has_sales: z.boolean(),
      setup: z.strictObject({
        has_booth: z.boolean(),
        has_menu: z.boolean(),
        booth_open: z.boolean(),
      }),
    })
    .optional(),
});

type Row = Record<string, unknown>;
type Table = "vendors" | "booths" | "vendor_entitlements" | "orders";

let tables: Record<Table, Row[]>;
let users: { id: string; email: string }[];
let failing: Table | "users" | null;
let rateLimited: boolean;
/** How one query, named `table:columns`, misbehaves. */
let faults: Record<string, "error" | "throw" | "hang">;
let hung: ((reason: Error) => void)[];
let lookupDelayMs: number;
/** How many rows each `table:columns` query has been handed. */
let rowsRead: Record<string, number>;

const ROW_CAP = 1000;

// The only `or` syntax the route sends; anything else fails loudly.
function matches(row: Row, clause: string): boolean {
  const all = /^and\(([^)]*)\)$/.exec(clause);
  if (all) return all[1].split(",").every((c) => matches(row, c));
  const compare = /^(\w+)\.(eq|neq)\.(\w+)$/.exec(clause);
  if (compare) {
    return (row[compare[1]] === compare[3]) === (compare[2] === "eq");
  }
  const notNull = /^(\w+)\.not\.is\.null$/.exec(clause);
  if (notNull) return (row[notNull[1]] ?? null) !== null;
  const oneOf = /^(\w+)\.in\.\(([^)]*)\)$/.exec(clause);
  if (oneOf) return oneOf[2].split(",").includes(String(row[oneOf[1]]));
  throw new Error(`unsupported filter ${clause}`);
}

// Applies the filters, selected columns and row cap for real, so a dropped
// filter or missing page fails a test.
function query(table: Table) {
  let rows = tables[table];
  let columns: string[] = [];
  const fault = () => faults[`${table}:${columns.join(",")}`];
  const result = () => {
    const failed = failing === table || fault() === "error";
    return {
      data: failed
        ? null
        : rows
            .slice(0, ROW_CAP)
            .map((r) => Object.fromEntries(columns.map((c) => [c, r[c]]))),
      error: failed ? { message: "boom" } : null,
    };
  };
  const settle = () => {
    if (fault() === "throw") return Promise.reject(new Error("boom"));
    if (fault() === "hang") {
      return new Promise<ReturnType<typeof result>>((_, reject) => {
        hung.push(reject);
      });
    }
    const answer = result();
    const key = `${table}:${columns.join(",")}`;
    rowsRead[key] = (rowsRead[key] ?? 0) + (answer.data?.length ?? 0);
    return Promise.resolve(answer);
  };
  const keep = (test: (row: Row) => boolean) => {
    rows = rows.filter(test);
    return builder;
  };
  const builder = {
    select: (list: string) => {
      columns = list.split(",").map((c) => c.trim());
      return builder;
    },
    order: () => builder,
    eq: (column: string, value: unknown) => keep((r) => r[column] === value),
    neq: (column: string, value: unknown) => keep((r) => r[column] !== value),
    in: (column: string, values: unknown[]) =>
      keep((r) => values.includes(r[column])),
    gte: (column: string, value: string) =>
      keep((r) => String(r[column]) >= value),
    or: (filter: string) => {
      // Commas inside an `in.(...)` list do not separate clauses.
      const clauses = filter.match(/[^,(]+(\([^)]*\))?/g) ?? [];
      return keep((r) => clauses.some((c) => matches(r, c)));
    },
    range: (from: number, to: number) => {
      rows = rows.slice(from, to + 1);
      return builder;
    },
    limit: (count: number) => {
      rows = rows.slice(0, count);
      return builder;
    },
    maybeSingle: () => {
      const { data, error } = result();
      return Promise.resolve({ data: data?.[0] ?? null, error });
    },
    then: (
      resolve: (value: ReturnType<typeof result>) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => settle().then(resolve, reject),
  };
  return builder;
}

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () =>
    Promise.resolve({
      auth: {
        admin: {
          listUsers: () =>
            Promise.resolve(
              failing === "users"
                ? { data: { users: [] }, error: { message: "boom" } }
                : { data: { users }, error: null },
            ),
        },
      },
      rpc: () =>
        new Promise((resolve) => {
          const answer = () => resolve({ data: !rateLimited, error: null });
          if (lookupDelayMs) setTimeout(answer, lookupDelayMs);
          else answer();
        }),
      from: query,
    }),
}));

import { GET } from "./route";

// Noon in Singapore, so both boundaries are well inside their days.
const NOW = new Date("2026-06-10T04:00:00.000Z");

function call(email = "vendor@example.com", secret = "secret") {
  return GET(
    new Request(
      `https://qkit.test/api/merqo/vendor-metrics?email=${encodeURIComponent(email)}`,
      { headers: { authorization: `Bearer ${secret}` } },
    ),
  );
}

function order(over: Row = {}): Row {
  return {
    order_number: "001",
    booth_id: "b1",
    is_test: false,
    status: "completed",
    payment_status: "confirmed",
    total_cents: 500,
    created_at: "2026-06-10T03:00:00.000Z",
    ...over,
  };
}

function booth(over: Row = {}): Row {
  return {
    id: "b1",
    vendor_id: "u1",
    is_active: true,
    created_at: "2026-01-02T00:00:00.000Z",
    hours: null,
    menu_items: [],
    ...over,
  };
}

const item = { id: "m1", name: "Kopi", price_cents: 200, available: true };

const freePlan = () => {
  tables.vendor_entitlements = [];
};

function passOnly(startsAt: string) {
  tables.vendor_entitlements = [
    {
      vendor_id: "u1",
      tier: "free",
      founder: false,
      stats_window: "today",
      event_pass_starts_at: startsAt,
      event_pass_ends_at: "2026-06-20T00:00:00.000Z",
      valid_until: null,
    },
  ];
}

async function overview() {
  const res = await call();
  expect(res.status).toBe(200);
  const body = contract.parse(await res.json());
  if (!body.overview) throw new Error("overview omitted");
  return body.overview;
}

const total = (count: number, cents = count * 500) => ({ count, cents });

async function values() {
  const res = await call();
  expect(res.status).toBe(200);
  const body = contract.parse(await res.json());
  return body.metrics.map((m) => [m.key, m.value]);
}

describe("GET /api/merqo/vendor-metrics", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.stubEnv("MERQO_METRICS_SECRET", "secret");
    vi.spyOn(console, "error").mockImplementation(() => {});
    users = [{ id: "u1", email: "Vendor@example.com" }];
    tables = {
      vendors: [{ id: "u1", created_at: "2026-01-01T00:00:00.000Z" }],
      booths: [booth(), booth({ id: "someone-else", vendor_id: "u2" })],
      vendor_entitlements: [
        {
          vendor_id: "u1",
          tier: "qkit",
          founder: false,
          stats_window: "90d",
          event_pass_starts_at: null,
          event_pass_ends_at: null,
          valid_until: null,
        },
      ],
      orders: [],
    };
    failing = null;
    rateLimited = false;
    faults = {};
    hung = [];
    lookupDelayMs = 0;
    rowsRead = {};
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns the contract payload with the vendor's own real orders", async () => {
    tables.orders = [
      order(),
      order({ is_test: true }),
      order({ booth_id: "someone-else" }),
      order({ created_at: "2026-06-09T15:59:59.999Z" }),
      order({ created_at: "2026-06-03T03:59:59.999Z" }),
    ];
    expect(await values()).toEqual([
      ["orders_7d", "2"],
      ["sales_7d", "S$10.00"],
      ["orders_today", "1"],
    ]);
  });

  it("returns zeros for a vendor with no booths or orders", async () => {
    tables.booths = tables.booths.filter((b) => b.vendor_id !== "u1");
    expect(await values()).toEqual([
      ["orders_7d", "0"],
      ["sales_7d", "S$0.00"],
      ["orders_today", "0"],
    ]);
  });

  it("omits the 7-day figures for a free vendor", async () => {
    tables.vendor_entitlements = [];
    tables.orders = [order()];
    expect(await values()).toEqual([["orders_today", "1"]]);
  });

  it("returns 401 for a bad secret", async () => {
    expect((await call("vendor@example.com", "wrong")).status).toBe(401);
  });

  it("returns 401 when the secret is not configured", async () => {
    vi.stubEnv("MERQO_METRICS_SECRET", "");
    expect((await call("vendor@example.com", "")).status).toBe(401);
  });

  it("returns 401 without an authorization header", async () => {
    const res = await GET(
      new Request(
        "https://qkit.test/api/merqo/vendor-metrics?email=vendor@example.com",
      ),
    );
    expect(res.status).toBe(401);
  });

  it("returns 400 for an invalid email", async () => {
    expect((await call("not-an-email")).status).toBe(400);
  });

  it("returns 429 when rate limited", async () => {
    rateLimited = true;
    expect((await call()).status).toBe(429);
  });

  it("returns 404 for an unknown email or a user with no vendor row", async () => {
    expect((await call("nobody@example.com")).status).toBe(404);
    tables.vendors = [];
    expect((await call()).status).toBe(404);
  });

  it.each([
    "users",
    "vendors",
    "booths",
    "vendor_entitlements",
    "orders",
  ] as const)("returns 503 when the %s read fails", async (source) => {
    failing = source;
    expect((await call()).status).toBe(503);
  });

  const mixed = () => [
    order({ total_cents: 100 }),
    order({ total_cents: 200, payment_status: "not_required" }),
    order({ total_cents: 400, payment_status: "claimed" }),
    order({ total_cents: 800, payment_status: "claimed", order_number: null }),
    order({ total_cents: 1600, payment_status: "pending" }),
    order({ total_cents: 3200, payment_status: "pending", order_number: null }),
    order({ total_cents: 6400, status: "cancelled" }),
    order({ total_cents: 12800, is_test: true }),
    order({
      total_cents: 25600,
      status: "cancelled",
      payment_status: "not_required",
    }),
  ];

  it("counts settled non-test orders, and cancelled ones once paid, as sales", async () => {
    tables.orders = mixed();
    const { sales, has_sales } = await overview();
    expect(sales.today).toEqual(total(3, 6700));
    expect(sales.week).toEqual(total(3, 6700));
    expect(has_sales).toBe(true);
  });

  it("keeps the tile's figures, less abandoned checkouts", async () => {
    tables.orders = mixed();
    expect(await values()).toEqual([
      ["orders_7d", "5"],
      ["sales_7d", "S$3.00"],
      ["orders_today", "5"],
    ]);
  });

  it.each([
    [
      "a cancelled counter order",
      { status: "cancelled", payment_status: "not_required" },
    ],
    ["a test order", { is_test: true }],
    ["a claimed payment", { payment_status: "claimed" }],
    ["a pending payment", { payment_status: "pending" }],
    [
      "an abandoned checkout",
      { payment_status: "pending", order_number: null },
    ],
    [
      "an unnumbered counter order",
      { payment_status: "not_required", order_number: null },
    ],
    ["another vendor's order", { booth_id: "someone-else" }],
  ])("does not take %s as a first sale", async (_name, over) => {
    tables.orders = [
      order({ created_at: "2025-01-01T00:00:00.000Z", ...over }),
    ];
    expect((await overview()).has_sales).toBe(false);
  });

  it.each([
    ["a confirmed payment", {}],
    ["a cancelled but paid order", { status: "cancelled" }],
    ["a counter order", { payment_status: "not_required" }],
  ])("finds %s older than every period", async (_name, over) => {
    tables.orders = [
      order({ created_at: "2025-01-01T00:00:00.000Z", ...over }),
    ];
    const result = await overview();
    expect(result.has_sales).toBe(true);
    expect(result.sales.week).toEqual(total(0));
  });

  it("splits today, yesterday and the week on Singapore midnights", async () => {
    const at = (created_at: string, total_cents: number) =>
      order({ created_at, total_cents });
    tables.orders = [
      at("2026-06-09T16:00:00.000Z", 1),
      at("2026-06-09T15:59:59.999Z", 2),
      at("2026-06-08T16:00:00.000Z", 4),
      at("2026-06-08T15:59:59.999Z", 8),
      at("2026-06-03T16:00:00.000Z", 16),
      at("2026-06-03T15:59:59.999Z", 32),
    ];
    expect((await overview()).sales).toEqual({
      today: total(1, 1),
      yesterday: total(2, 6),
      week: total(5, 31),
    });
  });

  it("reads back far enough for the tile, past the overview's week", async () => {
    tables.orders = [order({ created_at: "2026-06-03T05:00:00.000Z" })];
    expect((await overview()).sales.week).toEqual(total(0));
    expect((await values())[0]).toEqual(["orders_7d", "1"]);
  });

  const twoDays = () => [
    order({ created_at: "2026-06-10T01:00:00.000Z" }),
    order({ created_at: "2026-06-09T03:00:00.000Z" }),
    order({ created_at: "2026-06-05T03:00:00.000Z" }),
  ];

  it("gives a free vendor today and yesterday but no week", async () => {
    freePlan();
    tables.orders = twoDays();
    expect((await overview()).sales).toEqual({
      today: total(1),
      yesterday: total(1),
      week: null,
    });
    expect(await values()).toEqual([["orders_today", "1"]]);
  });

  it("gives a Pro vendor the week", async () => {
    tables.orders = twoDays();
    expect((await overview()).sales.week).toEqual(total(3));
  });

  it.each([
    "2026-06-01T00:00:00.000Z",
    // Exactly the start of the week.
    "2026-06-03T16:00:00.000Z",
  ])("gives a pass started at %s the week", async (startsAt) => {
    passOnly(startsAt);
    tables.orders = twoDays();
    expect((await overview()).sales.week).toEqual(total(3));
  });

  it("hides a part week and never clamps today or yesterday to the pass", async () => {
    passOnly("2026-06-10T02:00:00.000Z");
    tables.orders = twoDays();
    expect((await overview()).sales).toEqual({
      today: total(1),
      yesterday: total(1),
      week: null,
    });
    expect((await values()).at(-1)).toEqual(["orders_today", "0"]);
  });

  it("withholds the week from a pass started just after it began", async () => {
    passOnly("2026-06-03T16:00:00.001Z");
    expect((await overview()).sales.week).toBeNull();
  });

  it.each([
    ["a Pro vendor", () => {}],
    ["a free vendor", freePlan],
  ])("reads no orders older than %s needs, once", async (_name, plan) => {
    plan();
    tables.orders = [
      order(),
      order({ created_at: "2025-01-01T00:00:00.000Z" }),
    ];
    await overview();
    expect(
      rowsRead["orders:status,payment_status,total_cents,created_at"],
    ).toBe(1);
  });

  it("counts past the 1000-row cap", async () => {
    tables.orders = Array.from({ length: 1500 }, () => order());
    expect((await overview()).sales.today).toEqual(total(1500));
    expect((await values())[0]).toEqual(["orders_7d", "1500"]);
  });

  it("covers more than 100 booths", async () => {
    tables.booths = Array.from({ length: 250 }, (_, i) =>
      booth({ id: `b${i}` }),
    );
    tables.orders = Array.from({ length: 250 }, (_, i) =>
      order({ booth_id: `b${i}` }),
    );
    expect((await overview()).sales.today).toEqual(total(250));
    tables.orders = [
      order({ booth_id: "b220", created_at: "2025-01-01T00:00:00.000Z" }),
    ];
    expect((await overview()).has_sales).toBe(true);
  });

  it("reads booth setup past the 1000-row cap", async () => {
    tables.booths = Array.from({ length: 1001 }, (_, i) =>
      booth({
        id: `b${i}`,
        is_active: i === 1000,
        menu_items: i === 1000 ? [item] : [],
      }),
    );
    expect((await overview()).setup).toEqual({
      has_booth: true,
      has_menu: true,
      booth_open: true,
    });
  });

  it("returns a true empty state for a vendor with no booths", async () => {
    tables.booths = [
      booth({ id: "someone-else", vendor_id: "u2", menu_items: [item] }),
    ];
    tables.orders = [order({ booth_id: "someone-else" })];
    expect(await overview()).toEqual({
      sales: { today: total(0), yesterday: total(0), week: total(0) },
      has_sales: false,
      setup: { has_booth: false, has_menu: false, booth_open: false },
    });
  });

  it.each([
    ["an inactive booth", { is_active: false }],
    [
      "a booth outside its hours",
      { hours: { mode: "daily", open: "18:00", close: "22:00" } },
    ],
  ])("does not report %s as open", async (_name, over) => {
    tables.booths = [booth({ menu_items: [{ name: "broken" }], ...over })];
    expect((await overview()).setup).toEqual({
      has_booth: true,
      has_menu: false,
      booth_open: false,
    });
  });

  it("reports a free vendor's paused second booth as closed", async () => {
    tables.booths = [
      booth({
        is_active: true,
        hours: { mode: "daily", open: "18:00", close: "22:00" },
      }),
      booth({ id: "b2", created_at: "2026-02-01T00:00:00.000Z" }),
    ];
    expect((await overview()).setup.booth_open).toBe(true);
    freePlan();
    expect((await overview()).setup.booth_open).toBe(false);
  });

  const HAS_SALES = "orders:id";
  const SETUP = "booths:id,is_active,created_at,hours,menu_items";

  it.each([
    [HAS_SALES, "error"],
    [HAS_SALES, "throw"],
    [SETUP, "error"],
    [SETUP, "throw"],
  ] as const)(
    "sends the metrics without the overview on a %s %s",
    async (source, fault) => {
      faults = { [source]: fault };
      tables.orders = [order()];
      const res = await call();
      expect(res.status).toBe(200);
      const body = contract.parse(await res.json());
      expect(body).not.toHaveProperty("overview");
      expect(body.metrics).toHaveLength(3);
      expect(console.error).toHaveBeenCalled();
    },
  );

  it.each([
    [HAS_SALES, 0],
    [SETUP, 0],
    // The deadline counts from the request, not from the overview reads.
    [SETUP, 1000],
  ])(
    "drops a hung %s read at 1500 ms after a %i ms lookup",
    async (source, delay) => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
      faults = { [source]: "hang" };
      lookupDelayMs = delay;
      tables.orders = [order()];
      let done = false;
      const pending = call().then((res) => {
        done = true;
        return res;
      });
      await vi.advanceTimersByTimeAsync(1499);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(done).toBe(true);
      const res = await pending;
      expect(res.status).toBe(200);
      const body = contract.parse(await res.json());
      expect(body).not.toHaveProperty("overview");
      expect(body.metrics).toHaveLength(3);
      // A late failure must be handled, or vitest reports it as unhandled.
      hung.forEach((reject) => reject(new Error("late")));
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("drops an overview finished after the deadline", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    lookupDelayMs = 1500;
    const pending = call();
    await vi.advanceTimersByTimeAsync(1500);
    const body = contract.parse(await (await pending).json());
    expect(body).not.toHaveProperty("overview");
    expect(body.metrics).toHaveLength(3);
  });

  it("leaves no timer behind when the overview is in time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    await overview();
    expect(vi.getTimerCount()).toBe(0);
  });
});
