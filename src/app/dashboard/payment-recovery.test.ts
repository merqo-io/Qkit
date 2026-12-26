import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/paykit/payment-status/route";
import { cancelOrder } from "./order-cancel-actions";
import {
  reconcilePayments,
  sweepAbandonedPayments,
} from "./order-sweep-actions";
import { reconcileOrder } from "@/lib/paykit/reconcile";
import { resetTurns } from "@/lib/paykit/late-turns";
import { loadPreClaimContext } from "@/app/order/[boothId]/[orderNumber]/payment-actions";

type Row = Record<string, unknown>;

const h = vi.hoisted(() => ({
  db: {} as Record<string, Record<string, unknown>[]>,
  hits: new Map<string, number>(),
  strictHits: vi.fn(),
  tasks: [] as Promise<unknown>[],
  getCheckout: vi.fn(),
  createCheckout: vi.fn(),
  notifyVendor: vi.fn(),
  newOrderAlert: vi.fn(),
  print: vi.fn(),
  statusEvent: vi.fn(),
  audit: vi.fn(),
  displayNumber: vi.fn(),
  writeError: null as string | null,
  user: { id: "v1" } as { id: string } | null,
}));

// Postgres orders an enum column by declaration, not by spelling.
const PAYMENT_ENUM = ["not_required", "pending", "claimed", "confirmed"];
const sortKey = (column: string, value: unknown) =>
  column === "payment_status"
    ? String(PAYMENT_ENUM.indexOf(String(value)))
    : String(value);

// No row filtering beyond the query's own: a missing vendor filter shows.
function query(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let patch: Row | null = null;
  const sortBy: string[] = [];
  const descending = new Set<string>();
  let max = Infinity;
  const run = () => {
    let rows = (h.db[table] ?? []).filter((r) => filters.every((f) => f(r)));
    rows = [...rows].sort((a, b) => {
      for (const key of sortBy) {
        const diff = sortKey(key, a[key]).localeCompare(sortKey(key, b[key]));
        if (diff !== 0) return descending.has(key) ? -diff : diff;
      }
      return 0;
    });
    rows = rows.slice(0, max);
    if (patch && h.writeError)
      return { data: null, error: { message: h.writeError } };
    if (patch) for (const row of rows) Object.assign(row, patch);
    return { data: rows.map((r) => ({ ...r })), error: null };
  };
  const where = (f: (row: Row) => boolean) => {
    filters.push(f);
    return q;
  };
  const q = {
    select: () => q,
    update: (values: Row) => {
      patch = values;
      return q;
    },
    insert: (row: Row) => {
      h.db[table].push({ ...row });
      return Promise.resolve({ error: null });
    },
    eq: (c: string, v: unknown) => where((r) => r[c] === v),
    neq: (c: string, v: unknown) => where((r) => r[c] !== v),
    in: (c: string, v: unknown[]) => where((r) => v.includes(r[c])),
    lt: (c: string, v: string) => where((r) => String(r[c]) < v),
    gt: (c: string, v: string) => where((r) => String(r[c]) > v),
    not: (c: string, _op: string, list: string) =>
      where((r) => !list.slice(1, -1).split(",").includes(String(r[c]))),
    // Equality clauses, else finalize-paid-order's "not yet confirmed, or no
    // paid_at".
    or: (clauses: string) => {
      const parts = clauses.split(",").map((part) => part.split("."));
      return parts.every(([, op]) => op === "eq")
        ? where((r) => parts.some(([c, , v]) => String(r[c]) === v))
        : where((r) => r.payment_status !== "confirmed" || !r.paid_at);
    },
    order: (c: string, options?: { ascending: boolean }) => {
      if (options?.ascending === false) descending.add(c);
      sortBy.push(c);
      return q;
    },
    limit: (n: number) => {
      max = n;
      return q;
    },
    maybeSingle: () =>
      Promise.resolve({ data: run().data?.[0] ?? null, error: null }),
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve(run()).then(resolve),
  };
  return q;
}

const client = {
  from: query,
  rpc: (_name: string, args: { p_order_id: string }) => {
    const row = h.db.orders.find((o) => o.id === args.p_order_id)!;
    row.order_number ??= "0007";
    return Promise.resolve({ data: row.order_number, error: null });
  },
};

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => Promise.resolve(client),
  createServerClient: () => Promise.resolve(client),
}));
vi.mock("@/lib/supabase/get-user", () => ({
  getUser: () => Promise.resolve(h.user),
}));
vi.mock("@/lib/rate-limit", () => {
  const hit = (key: string, limit: number) => {
    const n = (h.hits.get(key) ?? 0) + 1;
    h.hits.set(key, n);
    return Promise.resolve(n <= limit);
  };
  return {
    clientIp: () => "203.0.113.5",
    rateLimit: hit,
    rateLimitStrict: (key: string, limit: number, windowSeconds: number) => {
      h.strictHits(key, limit, windowSeconds);
      return hit(key, limit);
    },
    rateLimitStrictState: async (
      key: string,
      limit: number,
      windowSeconds: number,
    ) => {
      h.strictHits(key, limit, windowSeconds);
      return (await hit(key, limit)) ? "open" : "full";
    },
    rateLimitState: (key: string, limit: number) =>
      Promise.resolve((h.hits.get(key) ?? 0) < limit ? "open" : "full"),
  };
});
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => {
    h.tasks.push(task());
  },
}));
vi.mock("@/lib/paykit/client", () => ({
  getCheckoutByOrderRef: h.getCheckout,
  createCheckout: h.createCheckout,
}));
vi.mock("@/lib/payment-reference", () => ({
  paymentReferenceForOrder: () => Promise.resolve(null),
}));
vi.mock("@/lib/merqo/customer-notify", () => ({
  notifyVendor: h.notifyVendor,
  notifyCustomer: vi.fn(),
}));
vi.mock("@/app/o/[code]/notify", () => ({
  notifyVendorTelegram: h.newOrderAlert,
  notifyPrintkit: h.print,
}));
vi.mock("@/lib/daily-order-number", () => ({
  vendorFacingOrderNumber: h.displayNumber,
}));
vi.mock("@/lib/audit", () => ({
  recordAudit: h.audit,
  recordOrderStatusEvent: h.statusEvent,
}));
vi.mock("@/lib/qkit-paykit-auth", () => ({
  paykitCallbackBearerOk: () => true,
}));

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

function addOrder(n: number, overrides: Row = {}) {
  const row: Row = {
    id: id(n),
    booth_id: "b1",
    status: "pending",
    source: "qr",
    order_number: null,
    payment_status: "pending",
    total_cents: 800,
    created_at: ago(5),
    customer_name: "Alex Tan",
    is_test: false,
    paid_at: null,
    cancel_reason: null,
    ...overrides,
  };
  h.db.orders.push(row);
  return row;
}

function held(status: string, extra: Row = {}) {
  return {
    ok: true,
    data: {
      transactionId: "tx",
      status,
      amountCents: 800,
      vendorId: "v1",
      claimedAt: null,
      confirmedAt: status === "confirmed" ? "2026-08-11T00:00:05Z" : null,
      ...extra,
    },
  };
}
const holds = (status: string, extra: Row = {}) =>
  h.getCheckout.mockResolvedValue(held(status, extra));
const answered = (status: number | null) => ({
  ok: false,
  status,
  error: status === 404 ? "Not found" : "no",
});
const fails = (status: number | null) =>
  h.getCheckout.mockResolvedValue(answered(status));
// A 404 from something that is not paykit's lookup route.
const strayNotFound = () =>
  h.getCheckout.mockResolvedValue({
    ok: false,
    status: 404,
    error: "PayKit returned an invalid response",
  });

async function settle() {
  await Promise.all(h.tasks.splice(0));
}
async function reconcile() {
  await reconcilePayments();
  await settle();
}
async function sweep() {
  await sweepAbandonedPayments();
  await settle();
}
// A later poll: every limiter window has rolled over.
const nextWindow = () => h.hits.clear();

const callback = (orderId: string) =>
  POST(
    new Request("https://qkit.test/api/paykit/payment-status", {
      method: "POST",
      body: JSON.stringify({ order_ref: orderId }),
    }),
  );

const looked = () => h.getCheckout.mock.calls.map((c) => c[0] as string);
const opsEvents = () => h.db.ops_events;

beforeEach(() => {
  h.strictHits.mockClear();
  h.db = {
    orders: [],
    ops_events: [],
    booths: [
      { id: "b1", vendor_id: "v1", requires_arrival_confirm: false },
      { id: "b2", vendor_id: "v2", requires_arrival_confirm: false },
    ],
  };
  h.hits.clear();
  h.tasks.length = 0;
  h.getCheckout.mockReset();
  resetTurns();
  vi.spyOn(Math, "random").mockReturnValue(0);
  h.createCheckout.mockReset();
  h.notifyVendor.mockReset().mockResolvedValue("sent");
  h.newOrderAlert.mockReset().mockResolvedValue(undefined);
  h.print.mockReset().mockResolvedValue(undefined);
  h.statusEvent.mockReset().mockResolvedValue(undefined);
  h.audit.mockReset();
  h.displayNumber.mockReset().mockResolvedValue("002");
  h.writeError = null;
  h.user = { id: "v1" };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("reconcilePayments", () => {
  it("recovers a lost confirm callback: confirms, starts and prints", async () => {
    const order = addOrder(1, {
      payment_status: "claimed",
      order_number: "0007",
    });
    holds("confirmed");
    await reconcile();
    expect(order).toMatchObject({
      payment_status: "confirmed",
      status: "preparing",
      paid_at: "2026-08-11T00:00:05Z",
    });
    expect(h.print).toHaveBeenCalledTimes(1);
    expect(h.statusEvent).toHaveBeenCalledTimes(1);
  });

  it("recovers a lost claim callback: numbers and alerts, without printing", async () => {
    const order = addOrder(1);
    holds("claimed");
    await reconcile();
    nextWindow();
    await reconcile();
    expect(order).toMatchObject({
      payment_status: "claimed",
      status: "pending",
      order_number: "0007",
    });
    expect(h.newOrderAlert).toHaveBeenCalledTimes(1);
    expect(h.print).not.toHaveBeenCalled();
  });

  it("leaves an order alone when paykit has no payment (404)", async () => {
    const order = addOrder(1, { payment_status: "claimed" });
    const before = { ...order };
    fails(404);
    await reconcile();
    expect(order).toEqual(before);
    expect(opsEvents()).toEqual([]);
  });

  it("clears a claim paykit no longer holds", async () => {
    const order = addOrder(1, {
      payment_status: "claimed",
      order_number: "0007",
    });
    holds("pending");
    await reconcile();
    expect(order.payment_status).toBe("pending");
  });

  it("does not undo a claim that lands while paykit is being read", async () => {
    const order = addOrder(1);
    h.getCheckout.mockImplementation(() => {
      order.payment_status = "claimed";
      return Promise.resolve(held("pending"));
    });
    await reconcile();
    expect(order.payment_status).toBe("claimed");
  });

  it.each([
    ["vendor", { vendorId: "v2" }],
    ["amount", { amountCents: 801 }],
  ])("refuses a %s mismatch and records it once", async (_name, extra) => {
    const order = addOrder(1, { payment_status: "claimed" });
    const before = { ...order };
    holds("confirmed", extra);
    await reconcile();
    h.hits.delete("paykit-reconcile:v1");
    h.hits.delete(`paykit-reconcile-order:${id(1)}`);
    await reconcile();
    expect(order).toEqual(before);
    expect(opsEvents()).toEqual([
      {
        vendor_id: "v1",
        kind: "webhook_rejected",
        ref: id(1),
        code: "transaction_mismatch",
      },
    ]);
    expect(h.print).not.toHaveBeenCalled();
  });

  it("never reads another vendor's orders, even if the database returns them", async () => {
    addOrder(1);
    addOrder(2, { booth_id: "b2" });
    holds("pending");
    await reconcile();
    expect(looked()).toEqual([id(1)]);
  });

  it("skips settled, cancelled and too-new orders, and reads open QR ones first", async () => {
    addOrder(1, { created_at: ago(0.5) });
    addOrder(2, { status: "cancelled" });
    addOrder(3, { status: "completed", payment_status: "claimed" });
    addOrder(4, { payment_status: "confirmed" });
    addOrder(5, { payment_status: "not_required" });
    addOrder(6, { source: "walkup" });
    addOrder(7, { status: "preparing", payment_status: "claimed" });
    fails(404);
    await reconcile();
    expect(looked()).toEqual([id(7), id(3), id(6)]);
    expect(h.getCheckout.mock.calls[0][1]).toBeLessThanOrEqual(3000);
  });

  it("reads at most 10, oldest first, and moves on to the rest next run", async () => {
    for (let n = 1; n <= 12; n++) addOrder(n, { created_at: ago(20 - n) });
    fails(404);
    await reconcile();
    expect(looked()).toEqual(Array.from({ length: 10 }, (_, i) => id(i + 1)));
    h.getCheckout.mockClear();
    h.hits.delete("paykit-reconcile:v1");
    await reconcile();
    expect(looked()).toEqual([id(11), id(12)]);
  });

  it("is not starved by orders that have stayed claimed for hours", async () => {
    for (let n = 1; n <= 50; n++)
      addOrder(n, { payment_status: "claimed", created_at: ago(7 * 60) });
    addOrder(51);
    fails(404);
    await reconcile();
    expect(looked()).toEqual([id(51)]);
  });

  it("reads unclaimed orders before a long line of claimed ones", async () => {
    for (let n = 1; n <= 50; n++)
      addOrder(n, { payment_status: "claimed", created_at: ago(120) });
    addOrder(51);
    fails(404);
    await reconcile();
    expect(looked()[0]).toBe(id(51));
    expect(looked()).toHaveLength(10);
  });

  it("refuses another vendor's order handed to it directly", async () => {
    const theirs = addOrder(1, { booth_id: "b2" });
    holds("confirmed");
    expect(await reconcileOrder(id(1), "v1")).toBe("unknown");
    expect(h.getCheckout).not.toHaveBeenCalled();
    expect(theirs.payment_status).toBe("pending");
  });

  it("runs once per window however many boards poll", async () => {
    addOrder(1);
    fails(404);
    await Promise.all([reconcile(), reconcile()]);
    expect(h.getCheckout).toHaveBeenCalledTimes(1);
  });
});

describe("reconcilePayments for walk-ups and completed orders", () => {
  const walkup = (n: number, overrides: Row = {}) =>
    addOrder(n, {
      source: "walkup",
      status: "preparing",
      order_number: "0007",
      ...overrides,
    });

  it("repairs a walk-up paid through paykit, without restarting it", async () => {
    const order = walkup(1);
    holds("confirmed");
    await reconcile();
    expect(order).toMatchObject({
      payment_status: "confirmed",
      status: "preparing",
      paid_at: "2026-08-11T00:00:05Z",
    });
    expect(h.statusEvent).not.toHaveBeenCalled();
  });

  it("leaves a cash walk-up as it is", async () => {
    const order = walkup(1);
    const before = { ...order };
    fails(404);
    await reconcile();
    expect(order).toEqual(before);
  });

  it.each([
    ["qr", "pending"],
    ["qr", "claimed"],
    ["walkup", "pending"],
  ])(
    "updates payment only on a completed %s order marked %s",
    async (source, paymentStatus) => {
      const order = addOrder(1, {
        source,
        status: "completed",
        order_number: "0007",
        payment_status: paymentStatus,
      });
      holds("confirmed");
      await reconcile();
      expect(order).toMatchObject({
        payment_status: "confirmed",
        status: "completed",
      });
      expect(h.print).not.toHaveBeenCalled();
      expect(h.newOrderAlert).not.toHaveBeenCalled();
      expect(h.notifyVendor).not.toHaveBeenCalled();
      expect(h.statusEvent).not.toHaveBeenCalled();
    },
  );

  it("neither numbers nor alerts a completed order without a number", async () => {
    const order = addOrder(1, { status: "completed" });
    holds("claimed");
    await reconcile();
    expect(order).toMatchObject({
      payment_status: "claimed",
      order_number: null,
    });
    expect(h.newOrderAlert).not.toHaveBeenCalled();
  });

  it("checks open QR orders first, then at most 2 others, in turn", async () => {
    for (let n = 1; n <= 4; n++) walkup(n, { created_at: ago(30 - n) });
    addOrder(5);
    fails(404);
    await reconcile();
    expect(looked()).toEqual([id(5), id(1), id(2)]);
    h.getCheckout.mockClear();
    h.hits.delete("paykit-reconcile:v1");
    await reconcile();
    expect(looked()).toEqual([id(3), id(4)]);
  });

  it("gives completed and claimed orders one of the two turns", async () => {
    for (let n = 1; n <= 3; n++) walkup(n, { created_at: ago(30 - n) });
    addOrder(4, { status: "completed" });
    walkup(5, { payment_status: "claimed" });
    fails(404);
    await reconcile();
    expect(looked()).toEqual([id(4), id(1)]);
  });

  it("does not let cash walk-ups take the place of a new QR order", async () => {
    for (let n = 1; n <= 60; n++) walkup(n, { created_at: ago(60) });
    addOrder(61);
    fails(404);
    await reconcile();
    expect(looked()[0]).toBe(id(61));
    expect(looked()).toHaveLength(3);
  });

  it("reaches an old completed order and an old PayKit walk-up among 120 cash ones", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    addOrder(1, { status: "completed", created_at: ago(180) });
    walkup(2, { created_at: ago(170) });
    for (let n = 3; n <= 122; n++)
      walkup(n, { created_at: ago(160 - n), status: "completed" });
    for (let n = 123; n <= 242; n++) walkup(n, { created_at: ago(300 - n) });
    fails(404);
    for (let run = 0; run < 125; run++) {
      h.hits.clear();
      await reconcile();
      vi.advanceTimersByTime(30_000);
    }
    expect(looked()).toContain(id(1));
    expect(looked()).toContain(id(2));
    vi.useRealTimers();
  });

  it("skips cancelled, settled, week-old and other vendors' walk-ups", async () => {
    walkup(1, { status: "cancelled" });
    walkup(2, { payment_status: "confirmed" });
    walkup(3, { payment_status: "not_required" });
    walkup(4, { created_at: ago(7 * 60) });
    walkup(5, { booth_id: "b2" });
    walkup(6, { created_at: ago(0.5) });
    fails(404);
    await reconcile();
    expect(looked()).toEqual([]);
  });
});

describe("the pay step for a paid order", () => {
  function paidAtCheckout() {
    const order = addOrder(1, { access_token: id(99), booth_id: id(50) });
    h.db.booths.push({
      id: id(50),
      vendor_id: "v1",
      name: "Kopi",
      requires_arrival_confirm: false,
    });
    h.createCheckout.mockResolvedValue({
      ok: true,
      data: { transactionId: "tx", status: "confirmed" },
    });
    return order;
  }
  const payStepResult = () =>
    loadPreClaimContext(id(50), id(99), "https://qkit.test");

  it.each([
    ["times out", () => fails(null)],
    ["answers 404", () => fails(404)],
    ["answers pending", () => holds("pending")],
    ["holds another amount", () => holds("confirmed", { amountCents: 1 })],
  ])(
    "still numbers the order when the second lookup %s",
    async (_l, second) => {
      const order = paidAtCheckout();
      second();
      expect(await payStepResult()).toEqual({
        state: "placed",
        orderNumber: "0007",
      });
      expect(order.order_number).toBe("0007");
    },
  );

  it("starts a confirmed order whose callback was lost, and numbers it", async () => {
    const order = paidAtCheckout();
    holds("confirmed");
    expect(await payStepResult()).toEqual({
      state: "placed",
      orderNumber: "0007",
    });
    expect(order).toMatchObject({
      payment_status: "confirmed",
      status: "preparing",
    });
  });
});

describe("callback and reconcile together", () => {
  it.each(["claimed", "confirmed"])(
    "number, print and alert once (paykit holds %s)",
    async (status) => {
      const order = addOrder(1);
      holds(status);
      const [res] = await Promise.all([callback(id(1)), reconcile()]);
      expect(res.status).toBe(200);
      expect(order.order_number).toBe("0007");
      expect(order.payment_status).toBe(status);
      expect(h.newOrderAlert).toHaveBeenCalledTimes(1);
      expect(h.print).toHaveBeenCalledTimes(status === "confirmed" ? 1 : 0);
      expect(h.statusEvent).toHaveBeenCalledTimes(
        status === "confirmed" ? 1 : 0,
      );
    },
  );
});

describe("sweepAbandonedPayments with paykit", () => {
  const old = { created_at: ago(31) };

  it("does not cancel an order whose claim callback was lost", async () => {
    const order = addOrder(1, old);
    holds("claimed");
    await sweep();
    expect(order).toMatchObject({
      status: "pending",
      payment_status: "claimed",
      order_number: "0007",
    });
  });

  it("applies a confirmed payment instead of cancelling", async () => {
    const order = addOrder(1, old);
    holds("confirmed");
    await sweep();
    expect(order).toMatchObject({
      status: "preparing",
      payment_status: "confirmed",
    });
  });

  it.each([null, 500, 401, 405])(
    "cancels nothing when paykit does not answer (%s)",
    async (status) => {
      const order = addOrder(1, old);
      fails(status);
      await sweep();
      expect(order.status).toBe("pending");
    },
  );

  it.each(["pending", "404"])("cancels when paykit says %s", async (answer) => {
    const order = addOrder(1, old);
    if (answer === "404") fails(404);
    else holds("pending");
    await sweep();
    expect(order).toMatchObject({
      status: "cancelled",
      cancel_reason: "unpaid",
    });
    expect(h.statusEvent).toHaveBeenCalledWith({
      order_id: id(1),
      from_status: "pending",
      to_status: "cancelled",
      actor: "v1",
    });
  });

  it("logs each cancel as a status change, not a vendor audit entry", async () => {
    addOrder(1, old);
    addOrder(2, old);
    fails(404);
    await sweep();
    expect(h.statusEvent).toHaveBeenCalledTimes(2);
    expect(h.audit).not.toHaveBeenCalled();
  });

  it("records nothing when the cancel write fails", async () => {
    addOrder(1, old);
    fails(404);
    h.writeError = "boom";
    await sweep();
    expect(h.statusEvent).not.toHaveBeenCalled();
  });

  it("leaves a younger order alone, and does nothing signed out", async () => {
    const young = addOrder(1, { created_at: ago(29) });
    const due = addOrder(2, old);
    fails(404);
    h.user = null;
    await sweep();
    await reconcile();
    expect(due.status).toBe("pending");
    expect(h.getCheckout).not.toHaveBeenCalled();
    h.user = { id: "v1" };
    await sweep();
    expect(young.status).toBe("pending");
    expect(due.status).toBe("cancelled");
  });

  it("keeps an order whose paid transaction does not match it", async () => {
    const order = addOrder(1, old);
    holds("confirmed", { amountCents: 1 });
    await sweep();
    expect(order).toMatchObject({
      status: "pending",
      payment_status: "pending",
    });
  });

  it("does not cancel a claim that lands after the paykit check", async () => {
    const order = addOrder(1, old);
    h.getCheckout.mockImplementation(() => {
      order.payment_status = "claimed";
      return Promise.resolve(answered(404));
    });
    await sweep();
    expect(order.status).toBe("pending");
  });

  it("cancels nothing on a 404 that is not paykit's answer", async () => {
    const order = addOrder(1, old);
    strayNotFound();
    await sweep();
    expect(order.status).toBe("pending");
  });

  it("does not cancel an order whose status moves during the paykit check", async () => {
    const order = addOrder(1, old);
    h.getCheckout.mockImplementation(() => {
      order.status = "preparing";
      return Promise.resolve(answered(404));
    });
    await sweep();
    expect(order.status).toBe("preparing");
  });

  it("reaches a newer unpaid order behind ones that stay unknown", async () => {
    for (let n = 1; n <= 12; n++) addOrder(n, { created_at: ago(100 - n) });
    const newer = addOrder(13, old);
    h.getCheckout.mockImplementation((orderId: string) =>
      Promise.resolve(answered(orderId === newer.id ? 404 : 500)),
    );
    await sweep();
    expect(looked()).toHaveLength(10);
    expect(newer.status).toBe("pending");
    // The next poll: the run window has passed, the recheck windows have not.
    h.hits.delete("paykit-sweep:v1");
    await sweep();
    expect(looked()).toHaveLength(13);
    expect(newer.status).toBe("cancelled");
  });

  it("asks about an order the lookup cap turned away on the next run", async () => {
    addOrder(1, old);
    h.hits.set("paykit-background-lookup", 60);
    fails(404);
    await sweep();
    expect(h.getCheckout).not.toHaveBeenCalled();
    h.hits.delete("paykit-background-lookup");
    h.hits.delete("paykit-sweep:v1");
    await sweep();
    expect(looked()).toEqual([id(1)]);
  });

  it("leaves another vendor's orders unread and uncancelled", async () => {
    const theirs = addOrder(1, { ...old, booth_id: "b2" });
    fails(404);
    await sweep();
    expect(h.getCheckout).not.toHaveBeenCalled();
    expect(theirs.status).toBe("pending");
  });
});

describe("cancelOrder with paykit", () => {
  const refused = {
    success: false,
    error: "Paid orders can't be cancelled. Refund the customer directly.",
  };

  it.each(["claimed", "pending"])(
    "applies and refuses when paykit says confirmed (qkit says %s)",
    async (paymentStatus) => {
      const order = addOrder(1, { payment_status: paymentStatus });
      holds("confirmed");
      expect(await cancelOrder(id(1))).toEqual(refused);
      expect(order).toMatchObject({
        payment_status: "confirmed",
        status: "preparing",
      });
    },
  );

  it.each([null, 500, 404])(
    "lets the vendor cancel when paykit answers %s",
    async (status) => {
      const order = addOrder(1, { payment_status: "claimed" });
      fails(status);
      expect(await cancelOrder(id(1))).toEqual({ success: true });
      expect(order.status).toBe("cancelled");
    },
  );

  it("cancels a claimed order paykit has not confirmed", async () => {
    const order = addOrder(1, {
      payment_status: "claimed",
      order_number: "0007",
    });
    holds("claimed");
    expect(await cancelOrder(id(1))).toEqual({ success: true });
    expect(order.status).toBe("cancelled");
    expect(h.newOrderAlert).not.toHaveBeenCalled();
  });

  it("records a claim qkit never heard about and refuses that cancel", async () => {
    const order = addOrder(1);
    holds("claimed");
    expect(await cancelOrder(id(1))).toEqual({
      success: false,
      error:
        "The customer says they have paid. Check the payment before cancelling.",
    });
    expect(order).toMatchObject({
      status: "pending",
      payment_status: "claimed",
      order_number: "0007",
    });
    // Now that the vendor can see the claim, cancelling stays their call.
    expect(await cancelOrder(id(1))).toEqual({ success: true });
    expect(order.status).toBe("cancelled");
  });

  it("does not ask paykit about an order that takes no payment", async () => {
    addOrder(1, { payment_status: "not_required" });
    await cancelOrder(id(1));
    expect(h.getCheckout).not.toHaveBeenCalled();
  });

  it("loses to a confirmation that lands between the check and the write", async () => {
    const order = addOrder(1, { payment_status: "claimed" });
    h.getCheckout.mockImplementation(() => {
      // The read above the write still sees "claimed"; status does not move,
      // as in an arrival-confirmation booth.
      queueMicrotask(() => (order.payment_status = "confirmed"));
      return Promise.resolve(held("claimed"));
    });
    expect(await cancelOrder(id(1))).toMatchObject({ success: false });
    expect(order).toMatchObject({
      status: "pending",
      payment_status: "confirmed",
    });
  });

  it("stops when a claim lands between the check and the write", async () => {
    const order = addOrder(1);
    h.getCheckout.mockImplementation(() => {
      queueMicrotask(() => (order.payment_status = "claimed"));
      return Promise.resolve(held("pending"));
    });
    expect(await cancelOrder(id(1))).toEqual({
      success: false,
      error: "Order changed. Please refresh.",
    });
    expect(order.status).toBe("pending");
  });

  it("alerts when a cancel wins while a confirmation is being applied", async () => {
    const order = addOrder(1, {
      payment_status: "claimed",
      order_number: "0007",
    });
    h.getCheckout.mockImplementation(() => {
      order.status = "cancelled";
      return Promise.resolve(held("confirmed"));
    });
    await reconcile();
    expect(order.status).toBe("cancelled");
    expect(h.print).not.toHaveBeenCalled();
    expect(h.notifyVendor).toHaveBeenCalledTimes(1);
  });
});

describe("money on a cancelled order", () => {
  const cancelled = { status: "cancelled", order_number: "0007" };

  it("alerts the vendor once, keeps it cancelled and answers 200", async () => {
    const order = addOrder(1, cancelled);
    holds("claimed");
    const first = await callback(id(1));
    holds("confirmed");
    const second = await callback(id(1));
    nextWindow();
    const third = await callback(id(1));
    for (const res of [first, second, third]) {
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, ignored: "cancelled" });
    }
    expect(order).toMatchObject({
      status: "cancelled",
      payment_status: "pending",
    });
    expect(h.notifyVendor).toHaveBeenCalledTimes(1);
    const [vendorId, message] = h.notifyVendor.mock.calls[0] as string[];
    expect(vendorId).toBe("v1");
    expect(message).toContain("cancelled order #002");
    expect(message).toContain("$8.00");
    expect(message).toContain("refund");
    expect(message).not.toContain("Alex");
    expect(message).not.toContain("\u2014");
    expect(opsEvents()).toEqual([
      {
        vendor_id: "v1",
        kind: "action_error",
        ref: id(1),
        code: "paid_after_cancel",
      },
    ]);
  });

  it("sends one message when two callbacks arrive at once", async () => {
    addOrder(1, cancelled);
    holds("confirmed");
    await Promise.all([callback(id(1)), callback(id(1))]);
    expect(h.notifyVendor).toHaveBeenCalledTimes(1);
  });

  it("tries again after a send that failed, and records that it failed", async () => {
    addOrder(1, cancelled);
    holds("claimed");
    h.notifyVendor.mockResolvedValueOnce("failed");
    await callback(id(1));
    expect(opsEvents().map((e) => e.code)).toEqual([
      "paid_after_cancel_unsent",
    ]);
    nextWindow();
    await callback(id(1));
    nextWindow();
    await callback(id(1));
    expect(h.notifyVendor).toHaveBeenCalledTimes(2);
    expect(opsEvents().map((e) => e.code)).toEqual([
      "paid_after_cancel_unsent",
      "paid_after_cancel",
    ]);
  });

  it("still sends when the order number cannot be worked out", async () => {
    addOrder(1, cancelled);
    holds("confirmed");
    h.displayNumber.mockRejectedValue(new Error("down"));
    await callback(id(1));
    expect(h.notifyVendor.mock.calls[0]?.[1]).toContain(
      "cancelled order #0007",
    );
  });

  it("says nothing when paykit holds no money for it", async () => {
    addOrder(1, cancelled);
    holds("pending");
    await callback(id(1));
    expect(h.notifyVendor).not.toHaveBeenCalled();
    expect(opsEvents()).toEqual([]);
  });

  it("answers 200 when the message cannot be sent", async () => {
    addOrder(1, cancelled);
    holds("confirmed");
    h.notifyVendor.mockRejectedValue(new Error("down"));
    expect((await callback(id(1))).status).toBe(200);
  });

  it("sends nothing for a test order", async () => {
    addOrder(1, { ...cancelled, is_test: true });
    holds("confirmed");
    await callback(id(1));
    expect(h.notifyVendor).not.toHaveBeenCalled();
  });
});

describe("the background lookup cap", () => {
  const KEY = "paykit-background-lookup";
  const useUp = () => h.hits.set(KEY, 60);

  it("leaves an unpaid order alone when the sweep is refused", async () => {
    const order = addOrder(1, { created_at: ago(31) });
    holds("pending");
    useUp();
    await sweep();
    expect(h.getCheckout).not.toHaveBeenCalled();
    expect(order.status).toBe("pending");
  });

  it("ends the reconcile run at the first refusal", async () => {
    addOrder(1);
    addOrder(2);
    holds("confirmed");
    useUp();
    await reconcile();
    expect(h.getCheckout).not.toHaveBeenCalled();
    expect(h.hits.has(`paykit-reconcile-order:${id(2)}`)).toBe(false);
  });

  it("stops walk-ups and completed orders from being looked up", async () => {
    addOrder(1, { source: "walkup" });
    addOrder(2, { status: "completed" });
    holds("confirmed");
    useUp();
    await reconcile();
    expect(h.getCheckout).not.toHaveBeenCalled();
  });

  it("leaves the shared cap to QR orders when the late bucket is spent", async () => {
    addOrder(1, { source: "walkup" });
    addOrder(2);
    fails(404);
    h.hits.set("paykit-background-late", 15);
    await reconcile();
    expect(looked()).toEqual([id(2)]);
    expect(h.hits.get(KEY)).toBe(1);
  });

  it("is asked before each walk-up lookup, and ends the run when spent", async () => {
    addOrder(1, { source: "walkup", created_at: ago(6) });
    addOrder(2, { source: "walkup", created_at: ago(5) });
    fails(404);
    h.hits.set("paykit-background-lookup", 59);
    await reconcile();
    expect(looked()).toEqual([id(1)]);
  });

  it("is not spent on an order that is not due", async () => {
    addOrder(1);
    h.hits.set(`paykit-reconcile-order:${id(1)}`, 1);
    await reconcile();
    expect(h.strictHits).not.toHaveBeenCalled();
  });

  it("is one key and limit for both loops", async () => {
    addOrder(1, { created_at: ago(31) });
    holds("pending");
    await reconcile();
    await sweep();
    expect(h.strictHits.mock.calls).toEqual([
      [KEY, 60, 60],
      [KEY, 60, 60],
    ]);
  });

  it("is not used by a vendor cancel", async () => {
    addOrder(1);
    holds("pending");
    useUp();
    await cancelOrder(id(1));
    expect(h.getCheckout).toHaveBeenCalled();
    expect(h.strictHits).not.toHaveBeenCalled();
  });
});
