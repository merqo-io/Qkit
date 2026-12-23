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
});

type Row = Record<string, unknown>;
type Table = "vendors" | "booths" | "vendor_entitlements" | "orders";

let tables: Record<Table, Row[]>;
let users: { id: string; email: string }[];
let failing: Table | "users" | null;
let rateLimited: boolean;

// Applies the filters for real, so a dropped is_test or date filter fails a test.
function query(table: Table) {
  let rows = tables[table];
  const failed = () => failing === table;
  const result = () => ({
    data: failed() ? null : rows,
    error: failed() ? { message: "boom" } : null,
  });
  const builder = {
    select: () => builder,
    order: () => builder,
    eq: (column: string, value: unknown) => {
      rows = rows.filter((r) => r[column] === value);
      return builder;
    },
    in: (column: string, values: unknown[]) => {
      rows = rows.filter((r) => values.includes(r[column]));
      return builder;
    },
    gte: (column: string, value: string) => {
      rows = rows.filter((r) => String(r[column]) >= value);
      return builder;
    },
    range: (from: number, to: number) => {
      rows = rows.slice(from, to + 1);
      return builder;
    },
    maybeSingle: () => {
      const { data, error } = result();
      return Promise.resolve({ data: data?.[0] ?? null, error });
    },
    then: (resolve: (value: ReturnType<typeof result>) => unknown) =>
      Promise.resolve(result()).then(resolve),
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
      rpc: () => Promise.resolve({ data: !rateLimited, error: null }),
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
    booth_id: "b1",
    is_test: false,
    status: "completed",
    payment_status: "confirmed",
    total_cents: 500,
    created_at: "2026-06-10T03:00:00.000Z",
    ...over,
  };
}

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
      booths: [
        { id: "b1", vendor_id: "u1" },
        { id: "someone-else", vendor_id: "u2" },
      ],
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
});
