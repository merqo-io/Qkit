import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reconcilePrintStatuses } from "./print-reconcile-actions";

type Row = Record<string, unknown>;

const h = vi.hoisted(() => ({
  user: { id: "v1" } as { id: string } | null,
  db: {} as Record<string, Record<string, unknown>[]>,
  errors: {} as Record<string, string>,
  hits: new Set<string>(),
  limits: [] as unknown[][],
  tasks: [] as Promise<unknown>[],
  serviceClients: 0,
}));

// Splits a PostgREST logic list on the commas outside parentheses.
function terms(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of list) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === "," && depth === 0) {
      out.push(current);
      current = "";
    } else current += char;
  }
  return [...out, current];
}

function matches(row: Row, term: string): boolean {
  if (term.startsWith("and("))
    return terms(term.slice(4, -1)).every((t) => matches(row, t));
  const [column, op, ...rest] = term.split(".");
  const value = rest.join(".");
  const actual = row[column];
  if (op === "is") return actual === null;
  if (op === "eq") return actual === value;
  if (op === "neq") return actual !== value;
  if (op === "in")
    return value.slice(1, -1).split(",").includes(String(actual));
  return actual !== null && Date.parse(String(actual)) < Date.parse(value);
}

// Applies only the query's own filters, so a missing vendor filter shows.
function query(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let patch: Row | null = null;
  let sortBy: string | null = null;
  let max = Infinity;
  const where = (f: (row: Row) => boolean) => {
    filters.push(f);
    return q;
  };
  const run = () => {
    const error = h.errors[patch ? `update:${table}` : table];
    if (error) return { data: null, error: { message: error } };
    let rows = h.db[table].filter((r) => filters.every((f) => f(r)));
    if (sortBy) {
      const key = sortBy;
      rows.sort((a, b) => String(a[key]).localeCompare(String(b[key])));
    }
    rows = rows.slice(0, max);
    if (patch) for (const row of rows) Object.assign(row, patch);
    return { data: rows.map((r) => ({ ...r })), error: null };
  };
  const q = {
    select: () => q,
    update: (values: Row) => {
      patch = values;
      return q;
    },
    eq: (c: string, v: unknown) => where((r) => r[c] === v),
    is: (c: string, v: unknown) => where((r) => r[c] === v),
    in: (c: string, v: unknown[]) => where((r) => v.includes(r[c])),
    gt: (c: string, v: string) =>
      where((r) => Date.parse(String(r[c])) > Date.parse(v)),
    not: (c: string, _op: string, list: string) =>
      where((r) => !list.slice(1, -1).split(",").includes(String(r[c]))),
    or: (list: string) => where((r) => terms(list).some((t) => matches(r, t))),
    order: (c: string) => {
      sortBy = c;
      return q;
    },
    limit: (n: number) => {
      max = n;
      return q;
    },
    then: (resolve: (value: ReturnType<typeof run>) => unknown) =>
      Promise.resolve(run()).then(resolve),
  };
  return q;
}

vi.mock("@/lib/supabase/get-user", () => ({
  getUser: () => Promise.resolve(h.user),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () => Promise.resolve({ from: query }),
  createServiceClient: () => {
    h.serviceClients++;
    return Promise.resolve({ from: query });
  },
}));
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: (...args: [string, number, number]) => {
    h.limits.push(args);
    const allowed = !h.hits.has(args[0]);
    h.hits.add(args[0]);
    return Promise.resolve(allowed);
  },
}));
vi.mock("next/server", () => ({
  after: (task: () => Promise<unknown>) => {
    h.tasks.push(task());
  },
}));

const NOW = Date.parse("2026-10-08T12:00:00.000Z");
const ago = (minutes: number) =>
  new Date(NOW - minutes * 60_000).toISOString().replace("Z", "123+00:00");
const ATTEMPT = "2026-10-08T11:59:00.654321Z";

function order(id: string, over: Row = {}): Row {
  return {
    id,
    booth_id: "b1",
    status: "preparing",
    print_status: "queued",
    print_status_updated_at: ago(10),
    created_at: ago(15),
    ...over,
  };
}

const row = (id: string) => h.db.orders.find((o) => o.id === id)!;

const fetchMock = vi.fn();
function answer(
  orders: Row[],
  beforeReply: () => void = () => {},
  status = 200,
) {
  fetchMock.mockImplementation(async () => {
    beforeReply();
    return {
      ok: status < 300,
      status,
      json: async () => (status < 300 ? { orders } : { error: "no" }),
    };
  });
}
const verdict = (
  source_ref: string,
  status: string,
  attempt_at: string | null = ATTEMPT,
) => ({ source_ref, status, attempt_at, failure_reason: null });
const asked = (): string[] =>
  JSON.parse(fetchMock.mock.calls[0][1].body).source_refs;

async function run() {
  await reconcilePrintStatuses();
  await Promise.all(h.tasks);
}

const originalFetch = global.fetch;
const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("PRINTKIT_KIT_SECRET", "s");
  vi.stubEnv("NEXT_PUBLIC_PRINTKIT_URL", "https://printkit.test");
  global.fetch = fetchMock as unknown as typeof fetch;
  fetchMock.mockReset();
  errorLog.mockClear();
  h.user = { id: "v1" };
  h.db = {
    booths: [
      { id: "b1", vendor_id: "v1" },
      { id: "b2", vendor_id: "v2" },
    ],
    orders: [order("o1")],
  };
  h.errors = {};
  h.hits.clear();
  h.limits = [];
  h.tasks = [];
  h.serviceClients = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  global.fetch = originalFetch;
});

describe("reconcilePrintStatuses candidates", () => {
  it("asks only about the vendor's own stuck labels, oldest first", async () => {
    h.db.orders = [
      order("newer", { created_at: ago(11) }),
      order("oldest", { created_at: ago(60) }),
      order("never-stamped", {
        print_status_updated_at: null,
        created_at: ago(30),
      }),
      order("just-queued", { print_status_updated_at: ago(1) }),
      order("young-unstamped", {
        print_status_updated_at: null,
        created_at: ago(1),
      }),
      order("printed", { print_status: "printed" }),
      order("cancelled", { status: "cancelled" }),
      order("completed", { status: "completed" }),
      order("yesterday", { created_at: ago(25 * 60) }),
      order("other-vendor", { booth_id: "b2" }),
    ];
    answer([]);

    await run();

    expect(asked()).toEqual(["oldest", "never-stamped", "newer"]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).vendor_id).toBe("v1");
  });

  it("asks about at most 20", async () => {
    h.db.orders = Array.from({ length: 25 }, (_, i) => order(`o${i}`));
    answer([]);

    await run();

    expect(asked()).toHaveLength(20);
  });

  it("makes no PrintKit call without a candidate", async () => {
    h.db.orders = [order("o1", { print_status: "printed" })];

    await run();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("makes no PrintKit call for a vendor with no booth", async () => {
    h.user = { id: "v3" };

    await run();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["booths", "orders"])(
    "logs and stops when %s cannot be read",
    async (table) => {
      h.errors[table] = "down";

      await run();

      expect(fetchMock).not.toHaveBeenCalled();
      expect(errorLog).toHaveBeenCalledTimes(1);
    },
  );
});

describe("reconcilePrintStatuses gates", () => {
  it("does nothing when signed out", async () => {
    h.user = null;

    await run();

    expect(h.limits).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does nothing when PrintKit is not configured", async () => {
    vi.stubEnv("PRINTKIT_KIT_SECRET", "");

    await run();

    expect(h.limits).toEqual([]);
    expect(h.tasks).toEqual([]);
  });

  it("runs once per vendor per window", async () => {
    answer([]);

    await run();
    await run();

    expect(h.limits[0]).toEqual(["printkit-reconcile:v1", 1, 25]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("reconcilePrintStatuses verdicts", () => {
  it.each(["printed", "failed"])(
    "writes a %s answer with PrintKit's attempt time",
    async (status) => {
      answer([verdict("o1", status)]);

      await run();

      expect(row("o1")).toMatchObject({
        print_status: status,
        print_status_updated_at: ATTEMPT,
      });
    },
  );

  it("fails an unknown label so it can be reprinted", async () => {
    answer([verdict("o1", "unknown", null)]);

    await run();

    expect(row("o1")).toMatchObject({
      print_status: "failed",
      print_status_updated_at: new Date(NOW).toISOString(),
    });
  });

  it("leaves a queued label alone", async () => {
    answer([verdict("o1", "queued")]);

    await run();

    expect(row("o1")).toEqual(order("o1"));
  });

  it("keeps the stored time when the answer has none", async () => {
    answer([verdict("o1", "printed", null)]);

    await run();

    expect(row("o1")).toMatchObject({
      print_status: "printed",
      print_status_updated_at: ago(10),
    });
  });

  it("repairs a label that was never stamped", async () => {
    h.db.orders = [order("o1", { print_status_updated_at: null })];
    answer([verdict("o1", "printed")]);

    await run();

    expect(row("o1").print_status).toBe("printed");
  });

  it.each([
    ["printed", ATTEMPT],
    ["failed", null],
    ["unknown", null],
  ])(
    "drops a %s answer when the label was requeued meanwhile",
    async (status, attempt) => {
      const requeued = ago(0);
      answer([verdict("o1", status, attempt)], () => {
        row("o1").print_status_updated_at = requeued;
      });

      await run();

      expect(row("o1")).toMatchObject({
        print_status: "queued",
        print_status_updated_at: requeued,
      });
    },
  );

  it.each([
    ["failed", ATTEMPT],
    ["unknown", null],
  ])(
    "drops a %s answer when the label printed meanwhile",
    async (status, attempt) => {
      // The time stays as read, so only the queued check can reject the write.
      answer([verdict("o1", status, attempt)], () => {
        row("o1").print_status = "printed";
      });

      await run();

      expect(row("o1")).toMatchObject({
        print_status: "printed",
        print_status_updated_at: ago(10),
      });
    },
  );

  it("drops an answer when an unstamped row gained a time meanwhile", async () => {
    h.db.orders = [order("o1", { print_status_updated_at: null })];
    answer([verdict("o1", "unknown", null)], () => {
      row("o1").print_status_updated_at = ago(0);
    });

    await run();

    expect(row("o1").print_status).toBe("queued");
  });

  it("ignores an order it did not ask about", async () => {
    h.db.orders.push(order("other", { booth_id: "b2" }));
    answer([verdict("other", "printed")]);

    await run();

    expect(row("other").print_status).toBe("queued");
  });

  it.each([404, 503])("changes nothing on a %s", async (status) => {
    answer([], undefined, status);

    await run();

    expect(row("o1")).toEqual(order("o1"));
    expect(h.serviceClients).toBe(0);
    expect(errorLog).toHaveBeenCalledExactlyOnceWith(
      "reconcilePrintStatuses: status lookup failed",
      status,
    );
  });

  it("changes nothing when the request times out", async () => {
    fetchMock.mockRejectedValue(new DOMException("aborted", "AbortError"));

    await run();

    expect(row("o1")).toEqual(order("o1"));
    expect(errorLog).toHaveBeenCalledTimes(1);
  });

  it("logs a failed write once and stops", async () => {
    h.db.orders.push(order("o2"));
    h.errors["update:orders"] = "denied";
    answer([verdict("o1", "printed"), verdict("o2", "printed")]);

    await run();

    expect(errorLog).toHaveBeenCalledTimes(1);
  });
});
