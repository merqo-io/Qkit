import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/paykit/payment-status/route";
import { cancelOrder } from "./order-cancel-actions";
import {
  reconcilePayments,
  sweepAbandonedPayments,
} from "./order-sweep-actions";

type Row = Record<string, unknown>;

const h = vi.hoisted(() => ({
  db: {} as Record<string, Record<string, unknown>[]>,
  hits: new Map<string, number>(),
  tasks: [] as Promise<unknown>[],
  getCheckout: vi.fn(),
  notifyVendor: vi.fn(),
  newOrderAlert: vi.fn(),
  print: vi.fn(),
  statusEvent: vi.fn(),
  audit: vi.fn(),
  writeError: null as string | null,
  user: { id: "v1" } as { id: string } | null,
}));

// No row filtering beyond the query's own: a missing vendor filter shows.
function query(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let patch: Row | null = null;
  let sortBy: string | null = null;
  let max = Infinity;
  const run = () => {
    let rows = (h.db[table] ?? []).filter((r) => filters.every((f) => f(r)));
    if (sortBy) {
      const key = sortBy;
      rows = [...rows].sort((a, b) =>
        String(a[key]).localeCompare(String(b[key])),
      );
    }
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
    not: (c: string, _op: string, list: string) =>
      where((r) => !list.slice(1, -1).split(",").includes(String(r[c]))),
    // Only finalize-paid-order's "not yet confirmed, or no paid_at" clause.
    or: () => where((r) => r.payment_status !== "confirmed" || !r.paid_at),
    order: (c: string) => {
      sortBy = c;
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
vi.mock("@/lib/rate-limit", () => ({
  clientIp: () => "203.0.113.5",
  rateLimit: (key: string, limit: number) => {
    const n = (h.hits.get(key) ?? 0) + 1;
    h.hits.set(key, n);
    return Promise.resolve(n <= limit);
  },
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => {
    h.tasks.push(task());
  },
}));
vi.mock("@/lib/paykit/client", () => ({
  getCheckoutByOrderRef: h.getCheckout,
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
  vendorFacingOrderNumber: () => Promise.resolve("002"),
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
const fails = (status: number | null) =>
  h.getCheckout.mockResolvedValue({ ok: false, status, error: "no" });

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
  h.notifyVendor.mockReset().mockResolvedValue(undefined);
  h.newOrderAlert.mockReset().mockResolvedValue(undefined);
  h.print.mockReset().mockResolvedValue(undefined);
  h.statusEvent.mockReset().mockResolvedValue(undefined);
  h.audit.mockReset();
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

  it("only looks at open QR orders older than a minute that await payment", async () => {
    addOrder(1, { created_at: ago(0.5) });
    addOrder(2, { status: "cancelled" });
    addOrder(3, { status: "completed", payment_status: "claimed" });
    addOrder(4, { payment_status: "confirmed" });
    addOrder(5, { payment_status: "not_required" });
    addOrder(6, { source: "walkup" });
    addOrder(7, { status: "preparing", payment_status: "claimed" });
    fails(404);
    await reconcile();
    expect(looked()).toEqual([id(7)]);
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

  it("runs once per window however many boards poll", async () => {
    addOrder(1);
    fails(404);
    await Promise.all([reconcile(), reconcile()]);
    expect(h.getCheckout).toHaveBeenCalledTimes(1);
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
      return Promise.resolve({ ok: false, status: 404, error: "no" });
    });
    await sweep();
    expect(order.status).toBe("pending");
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
    const order = addOrder(1, { payment_status: "claimed" });
    holds("claimed");
    expect(await cancelOrder(id(1))).toEqual({ success: true });
    expect(order.status).toBe("cancelled");
    expect(h.newOrderAlert).not.toHaveBeenCalled();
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
