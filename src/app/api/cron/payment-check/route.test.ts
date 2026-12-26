import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTurns } from "@/lib/paykit/late-turns";
import type { PaymentCheck } from "@/lib/paykit/reconcile";
import { POST } from "./route";

type Row = Record<string, unknown>;

const h = vi.hoisted(() => ({
  db: {} as Record<string, Record<string, unknown>[]>,
  // "<table>:<select|update|upsert>" entries fail with a database error.
  failing: new Set<string>(),
  hits: new Map<string, number>(),
  tasks: [] as Promise<unknown>[],
  reconcile: vi.fn(),
  take: vi.fn(),
  cap: vi.fn(),
  statusEvent: vi.fn(),
}));

function query(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let patch: Row | null = null;
  let max = Infinity;
  const run = () => {
    const op = patch ? "update" : "select";
    if (h.failing.has(`${table}:${op}`))
      return { data: null, error: { message: "boom" } };
    const rows = (h.db[table] ?? [])
      .filter((r) => filters.every((f) => f(r)))
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .slice(0, max);
    if (patch) for (const row of rows) Object.assign(row, patch);
    return { data: rows.map((r) => ({ ...r })), error: null };
  };
  const where = (test: (row: Row) => boolean) => {
    filters.push(test);
    return q;
  };
  const q = {
    select: () => q,
    update: (values: Row) => {
      patch = values;
      return q;
    },
    upsert: (values: Row) => {
      if (h.failing.has(`${table}:upsert`))
        return Promise.resolve({ error: { message: "boom" } });
      h.db[table] = [values];
      return Promise.resolve({ error: null });
    },
    eq: (c: string, v: unknown) => where((r) => r[c] === v),
    in: (c: string, v: unknown[]) => where((r) => v.includes(r[c])),
    lt: (c: string, v: string) => where((r) => String(r[c]) < v),
    order: () => q,
    limit: (n: number) => {
      max = n;
      return q;
    },
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve(run()).then(resolve),
  };
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => Promise.resolve({ from: query }),
  createServerClient: () => Promise.resolve({ from: query }),
}));
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: (key: string, limit: number) => {
    const n = (h.hits.get(key) ?? 0) + 1;
    h.hits.set(key, n);
    return Promise.resolve(n <= limit);
  },
}));
vi.mock("@/lib/paykit/background-lookups", () => ({
  takeBackgroundLookupState: h.take,
  backgroundLookupState: h.cap,
}));
vi.mock("@/lib/paykit/reconcile", () => ({ reconcileOrder: h.reconcile }));
vi.mock("@/lib/audit", () => ({ recordOrderStatusEvent: h.statusEvent }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => {
    h.tasks.push(task());
  },
}));

const SECRET = "cron-secret";
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

function addOrder(n: number, overrides: Row = {}) {
  const row: Row = {
    id: `o${n}`,
    booth_id: "b1",
    status: "pending",
    source: "qr",
    payment_status: "pending",
    cancel_reason: null,
    // A higher number is a younger order.
    created_at: ago(200 - n),
    ...overrides,
  };
  h.db.orders.push(row);
  return row;
}

const request = (authorization?: string) =>
  POST(
    new Request("https://qkit.test/api/cron/payment-check", {
      method: "POST",
      headers: authorization ? { authorization } : {},
    }),
  );

async function run() {
  const response = request(`Bearer ${SECRET}`);
  await Promise.all(h.tasks.splice(0));
  return response;
}

const looked = () => h.reconcile.mock.calls.map((c) => c[0] as string);
const beats = () => h.db.job_heartbeats;
const answer = (check: PaymentCheck) => h.reconcile.mockResolvedValue(check);

beforeEach(() => {
  h.db = {
    orders: [],
    booths: [
      { id: "b1", vendor_id: "v1" },
      { id: "b2", vendor_id: "v2" },
    ],
    job_heartbeats: [],
  };
  h.failing.clear();
  h.hits.clear();
  h.tasks.length = 0;
  h.reconcile.mockReset().mockResolvedValue("unpaid");
  h.take.mockReset().mockResolvedValue("open");
  h.cap.mockReset().mockResolvedValue("open");
  h.statusEvent.mockReset();
  resetTurns();
  vi.stubEnv("QKIT_CRON_SECRET", SECRET);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/cron/payment-check auth", () => {
  it("answers 503 and does nothing without the secret", async () => {
    vi.stubEnv("QKIT_CRON_SECRET", "");
    addOrder(1);
    expect((await run()).status).toBe(503);
    expect(h.reconcile).not.toHaveBeenCalled();
    expect(beats()).toEqual([]);
  });

  it.each([
    undefined,
    SECRET,
    "Bearer wrong-secret",
    `Bearer ${SECRET}x`,
    "Bearer ",
  ])("answers 401 for the header %s", async (header) => {
    addOrder(1);
    expect(request(header).status).toBe(401);
    expect(h.tasks).toEqual([]);
    expect(h.reconcile).not.toHaveBeenCalled();
  });

  it("answers 202", async () => {
    expect((await run()).status).toBe(202);
  });
});

describe("POST /api/cron/payment-check work", () => {
  it("cancels what paykit holds no money for, as nobody's action", async () => {
    const mine = addOrder(1);
    const theirs = addOrder(2, { booth_id: "b2" });
    await run();
    expect(h.reconcile.mock.calls.sort()).toEqual([
      ["o1", "v1"],
      ["o2", "v2"],
    ]);
    for (const order of [mine, theirs])
      expect(order).toMatchObject({
        status: "cancelled",
        cancel_reason: "unpaid",
      });
    expect(h.statusEvent).toHaveBeenCalledWith({
      order_id: "o1",
      from_status: "pending",
      to_status: "cancelled",
      actor: null,
    });
  });

  it.each(["confirmed", "claimed", "unknown"] as const)(
    "keeps an order paykit reports as %s",
    async (check) => {
      const order = addOrder(1);
      answer(check);
      await run();
      expect(order.status).toBe("pending");
      expect(h.statusEvent).not.toHaveBeenCalled();
      expect(beats()).toHaveLength(1);
    },
  );

  it.each([
    ["payment_status", "claimed"],
    ["status", "preparing"],
  ])(
    "does not cancel an order whose %s moves during the check",
    async (column, value) => {
      const order = addOrder(1);
      h.reconcile.mockImplementation(() => {
        order[column] = value;
        return Promise.resolve("unpaid");
      });
      await run();
      expect(order.status).not.toBe("cancelled");
      expect(h.statusEvent).not.toHaveBeenCalled();
    },
  );

  it("reads only unpaid pending QR orders older than 30 minutes", async () => {
    addOrder(1, { created_at: ago(29) });
    addOrder(2, { source: "walkup" });
    addOrder(3, { status: "preparing" });
    addOrder(4, { payment_status: "claimed" });
    addOrder(5, { payment_status: "not_required" });
    await run();
    expect(h.reconcile).not.toHaveBeenCalled();
    expect(beats()).toHaveLength(1);
  });

  it("asks about an order once in the recheck window, so later ones get a turn", async () => {
    for (let n = 1; n <= 25; n++) addOrder(n);
    answer("unknown");
    await run();
    const first = looked();
    expect(first).toHaveLength(20);
    h.reconcile.mockClear();
    await run();
    expect(looked()).toHaveLength(5);
    expect(new Set([...first, ...looked()]).size).toBe(25);
  });

  it("resumes after the last order when every one is due again", async () => {
    for (let n = 1; n <= 45; n++) addOrder(n);
    answer("unknown");
    for (let i = 0; i < 3; i++) {
      h.hits.clear();
      await run();
    }
    expect(looked()).toHaveLength(60);
    expect(new Set(looked()).size).toBe(45);
  });

  it("stops at the shared lookup cap and still counts as finished", async () => {
    addOrder(1);
    addOrder(2);
    h.take.mockResolvedValueOnce("open").mockResolvedValue("full");
    await run();
    expect(h.reconcile).toHaveBeenCalledTimes(1);
    expect(beats()).toHaveLength(1);
  });

  it("claims no recheck window while the cap is used up", async () => {
    addOrder(1);
    h.cap.mockResolvedValue("full");
    await run();
    expect(h.reconcile).not.toHaveBeenCalled();
    expect(beats()).toHaveLength(1);
    h.cap.mockResolvedValue("open");
    await run();
    expect(looked()).toEqual(["o1"]);
  });

  it("leaves an order the cap turns away due on the next run", async () => {
    addOrder(1);
    addOrder(2);
    answer("unknown");
    // The first lookup fills the cap.
    h.cap.mockResolvedValueOnce("open").mockResolvedValue("full");
    await run();
    expect(looked()).toHaveLength(1);
    h.cap.mockResolvedValue("open");
    await run();
    expect(new Set(looked())).toEqual(new Set(["o1", "o2"]));
    expect(looked()).toHaveLength(2);
  });

  it.each(["take", "cap"] as const)(
    "writes no heartbeat when the limiter fails on the %s",
    async (call) => {
      addOrder(1);
      h[call].mockResolvedValue("error");
      await run();
      expect(h.reconcile).not.toHaveBeenCalled();
      expect(beats()).toEqual([]);
    },
  );

  it("stops at the time budget and still counts as finished", async () => {
    addOrder(1);
    addOrder(2);
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    h.reconcile.mockImplementation(() => {
      clock.mockReturnValue(start + 41_000);
      return Promise.resolve("unknown");
    });
    await run();
    expect(h.reconcile).toHaveBeenCalledTimes(1);
    expect(beats()).toHaveLength(1);
  });

  it("writes the heartbeat with nothing to check", async () => {
    await run();
    expect(beats()).toEqual([
      { job: "payment-check", last_ok_at: expect.any(String) },
    ]);
  });

  it.each(["orders:select", "booths:select", "orders:update"])(
    "writes no heartbeat when %s fails",
    async (failing) => {
      addOrder(1);
      h.failing.add(failing);
      await run();
      expect(beats()).toEqual([]);
      expect(h.statusEvent).not.toHaveBeenCalled();
    },
  );

  it("only logs a heartbeat write that fails", async () => {
    h.failing.add("job_heartbeats:upsert");
    expect((await run()).status).toBe(202);
    expect(console.error).toHaveBeenCalledWith(
      "payment-check heartbeat failed",
      "boom",
    );
  });

  it("records one cancel when two runs overlap", async () => {
    const order = addOrder(1);
    // A limiter that fails open lets both runs ask.
    h.reconcile.mockImplementation(() => {
      h.hits.clear();
      return Promise.resolve("unpaid");
    });
    request(`Bearer ${SECRET}`);
    request(`Bearer ${SECRET}`);
    await Promise.all(h.tasks.splice(0));
    expect(order.status).toBe("cancelled");
    expect(h.statusEvent).toHaveBeenCalledTimes(1);
  });
});
