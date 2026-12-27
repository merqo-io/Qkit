import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { pollOrder, confirmArrival } from "./status-actions";

const { readEqMock, readGteMock, rpcMock } = vi.hoisted(() => ({
  readEqMock: vi.fn(),
  readGteMock: vi.fn(),
  rpcMock: vi.fn(),
}));

// Chainable stub: every builder method returns itself; the chain is
// awaitable directly (multi-row reads here never call a terminal
// .maybeSingle()/.single()) and .maybeSingle() also resolves the same
// result for the single-row lookups.
function chain(result: { data: unknown; error: unknown }) {
  const obj: Record<string, unknown> = {};
  let afterId: string | null = null;
  const self = () => obj;
  obj.select = self;
  obj.eq = (...args: unknown[]) => {
    readEqMock(...args);
    return obj;
  };
  obj.in = self;
  obj.or = self;
  obj.gte = (...args: unknown[]) => {
    readGteMock(...args);
    return obj;
  };
  obj.order = self;
  obj.gt = (_column: string, id: string) => {
    afterId = id;
    return obj;
  };
  obj.limit = (limit: number) => {
    if (limit !== 1000) return obj;
    if (!Array.isArray(result.data)) return Promise.resolve(result);
    const rows = result.data
      .map((row, index) => ({
        ...row,
        id: row.id ?? `fixture-${String(index).padStart(6, "0")}`,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
    return Promise.resolve({
      ...result,
      data: rows
        .filter((row) => afterId === null || row.id > afterId)
        .slice(0, 2),
    });
  };
  obj.range = (from: number, to: number) =>
    Promise.resolve({
      ...result,
      data: Array.isArray(result.data)
        ? result.data.slice(from, Math.min(to + 1, from + 2))
        : result.data,
    });
  obj.maybeSingle = () => Promise.resolve(result);
  obj.then = (resolve: (v: typeof result) => void) =>
    Promise.resolve(result).then(resolve);
  return obj;
}

const { createServiceClientMock, fromMock, rateLimitMockRef } = vi.hoisted(
  () => {
    const fromMock = vi.fn();
    return {
      // Arrival tests also need an update builder.
      createServiceClientMock: vi.fn(
        (): Promise<{ from: (...args: unknown[]) => unknown }> =>
          Promise.resolve({ from: fromMock, rpc: rpcMock }),
      ),
      fromMock,
      rateLimitMockRef: vi.fn(),
    };
  },
);

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: createServiceClientMock,
}));
// confirmArrival is rate-limited like unclaimPayment (payment-actions.ts) — a
// single shared mock ref since a module path can only be mocked once per file.
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: (...args: unknown[]) => rateLimitMockRef(...args),
  clientIp: () => "1.2.3.4",
}));
vi.mock("next/headers", () => ({ headers: () => Promise.resolve({}) }));

const BOOTH = "00000000-0000-4000-8000-000000000001";
const ORDER = "A17";
const TOKEN = "11111111-2222-4333-8444-555555555555";

const MISSING = { data: null, error: { code: "PGRST202", message: "nope" } };

const getOrderStatus = async (booth: string, order: string, token: string) =>
  (await pollOrder(booth, order, token, false))?.status ?? null;
const getWaitEstimate = async (booth: string, order: string, token: string) =>
  (await pollOrder(booth, order, token, true))?.wait ?? null;

beforeEach(() => {
  // Without migration 0156 the action reads table by table; the RPC path is
  // covered by its own block.
  rpcMock.mockReset().mockResolvedValue(MISSING);
  readGteMock.mockClear();
  createServiceClientMock.mockClear();
  readEqMock.mockClear();
  fromMock.mockReset().mockReturnValue(chain({ data: null, error: null }));
  rateLimitMockRef.mockReset().mockResolvedValue(true);
});

describe("pollOrder status, without migration 0156", () => {
  it("returns null for an invalid token without creating a client", async () => {
    const res = await getOrderStatus(BOOTH, ORDER, "not-a-uuid");
    expect(res).toBeNull();
    expect(createServiceClientMock).not.toHaveBeenCalled();
  });

  it("returns null when the token doesn't match any order", async () => {
    const res = await getOrderStatus(BOOTH, ORDER, TOKEN);
    expect(res).toBeNull();
  });

  it("returns the status for a matching token", async () => {
    fromMock.mockReturnValue(chain({ data: { status: "ready" }, error: null }));
    const res = await getOrderStatus(BOOTH, ORDER, TOKEN);
    expect(res).toBe("ready");
    expect(readEqMock.mock.calls).toEqual([
      ["booth_id", BOOTH],
      ["order_number", ORDER],
      ["access_token", TOKEN],
    ]);
  });

  it("returns null and logs on a real read error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    fromMock.mockReturnValue(chain({ data: null, error: { message: "boom" } }));
    const res = await getOrderStatus(BOOTH, ORDER, TOKEN);
    expect(res).toBeNull();
    expect(errorSpy).toHaveBeenCalledWith(
      "pollOrder: order read failed",
      "boom",
    );
    errorSpy.mockRestore();
  });

  it("returns null and never reads the order when rate-limited (token-holder polling amplification)", async () => {
    rateLimitMockRef.mockResolvedValue(false);
    fromMock.mockReturnValue(chain({ data: { status: "ready" }, error: null }));
    const res = await getOrderStatus(BOOTH, ORDER, TOKEN);
    expect(res).toBeNull();
    expect(fromMock).not.toHaveBeenCalled();
    expect(rateLimitMockRef).toHaveBeenCalledWith(
      `order-poll:${TOKEN}`,
      90,
      60,
    );
  });
});

describe("pollOrder estimate, without migration 0156", () => {
  it("counts all orders ahead beyond a two-row API cap", async () => {
    const target = {
      id: "target",
      status: "preparing",
      created_at: "2026-06-12T10:05:00Z",
      priority_bumped_at: null,
    };
    const active = [1, 2, 3].map((n) => ({
      ...target,
      id: String(n),
      created_at: `2026-06-12T10:0${n}:00Z`,
    }));
    fromMock
      .mockReturnValueOnce(chain({ data: target, error: null }))
      .mockReturnValueOnce(chain({ data: [...active, target], error: null }))
      .mockReturnValueOnce(chain({ data: [], error: null }));
    expect(await getWaitEstimate(BOOTH, ORDER, TOKEN)).toEqual({
      seconds: null,
      ordersAhead: 3,
    });
  });

  it("returns no estimate rather than a partial position after a late page failure", async () => {
    const target = {
      id: "target",
      status: "preparing",
      created_at: "2026-06-12T10:05:00Z",
      priority_bumped_at: null,
    };
    const query = chain({ data: [], error: null });
    query.limit = vi
      .fn()
      .mockResolvedValueOnce({ data: [target], error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "offline" } });
    fromMock
      .mockReturnValueOnce(chain({ data: target, error: null }))
      .mockReturnValueOnce(query);
    expect(await getWaitEstimate(BOOTH, ORDER, TOKEN)).toBeNull();
  });

  it("returns null for an invalid token without creating a client", async () => {
    const res = await getWaitEstimate(BOOTH, ORDER, "not-a-uuid");
    expect(res).toBeNull();
    expect(createServiceClientMock).not.toHaveBeenCalled();
  });

  it("returns null when the token doesn't match any order", async () => {
    const res = await getWaitEstimate(BOOTH, ORDER, TOKEN);
    expect(res).toBeNull();
  });

  it("returns null and never reads any order when rate-limited", async () => {
    rateLimitMockRef.mockResolvedValue(false);
    const res = await getWaitEstimate(BOOTH, ORDER, TOKEN);
    expect(res).toBeNull();
    expect(fromMock).not.toHaveBeenCalled();
    expect(rateLimitMockRef).toHaveBeenCalledWith(
      `order-poll:${TOKEN}`,
      90,
      60,
    );
  });

  it("computes an estimate from active orders ahead and recent wait history", async () => {
    const target = {
      id: "t",
      status: "pending",
      created_at: "2026-06-12T10:05:00Z",
      priority_bumped_at: null,
    };
    const active = [
      target,
      {
        id: "a",
        status: "preparing",
        created_at: "2026-06-12T10:00:00Z",
        priority_bumped_at: null,
      },
    ];
    const recent = Array.from({ length: 10 }, () => ({
      status: "completed",
      created_at: "2026-06-12T04:00:00Z",
      ready_at: "2026-06-12T04:02:00Z", // 120s wait each
      total_cents: 0,
      items: [],
    }));
    fromMock
      .mockReturnValueOnce(chain({ data: target, error: null }))
      .mockReturnValueOnce(chain({ data: active, error: null }))
      .mockReturnValueOnce(chain({ data: recent, error: null }));

    const res = await getWaitEstimate(BOOTH, ORDER, TOKEN);
    expect(res).toEqual({ seconds: 120, ordersAhead: 1 }); // 1 ahead * 120s avg
  });

  it("returns ordersAhead but a null seconds estimate below the minimum recent-order sample size", async () => {
    const target = {
      id: "t",
      status: "pending",
      created_at: "2026-06-12T10:05:00Z",
      priority_bumped_at: null,
    };
    const active = [
      target,
      {
        id: "a",
        status: "preparing",
        created_at: "2026-06-12T10:00:00Z",
        priority_bumped_at: null,
      },
    ];
    fromMock
      .mockReturnValueOnce(chain({ data: target, error: null }))
      .mockReturnValueOnce(chain({ data: active, error: null }))
      .mockReturnValueOnce(chain({ data: [], error: null }));

    const res = await getWaitEstimate(BOOTH, ORDER, TOKEN);
    expect(res).toEqual({ seconds: null, ordersAhead: 1 });
  });

  it("falls back to the vendor's default_prep_minutes below the sample size", async () => {
    const target = {
      id: "t",
      status: "pending",
      created_at: "2026-06-12T10:05:00Z",
      priority_bumped_at: null,
    };
    const active = [
      target,
      {
        id: "a",
        status: "preparing",
        created_at: "2026-06-12T10:00:00Z",
        priority_bumped_at: null,
      },
    ];
    fromMock
      .mockReturnValueOnce(chain({ data: target, error: null }))
      .mockReturnValueOnce(chain({ data: active, error: null }))
      .mockReturnValueOnce(chain({ data: [], error: null }))
      .mockReturnValueOnce(chain({ data: { vendor_id: "v1" }, error: null }))
      .mockReturnValueOnce(
        chain({
          data: {
            board_settings: {
              aging_min: 5,
              overdue_min: 10,
              sound_id: "chime",
              desktop_notify: false,
              undo_seconds: 4,
              daily_order_number_reset: false,
              show_wait_estimate: true,
              default_prep_minutes: 8,
              ready_auto_clear_min: 3,
            },
          },
          error: null,
        }),
      );

    const res = await getWaitEstimate(BOOTH, ORDER, TOKEN);
    expect(res).toEqual({ seconds: 480, ordersAhead: 1 }); // 1 ahead * 8min
  });

  it("returns a null seconds estimate when show_wait_estimate is off, even with plenty of real data", async () => {
    const target = {
      id: "t",
      status: "pending",
      created_at: "2026-06-12T10:05:00Z",
      priority_bumped_at: null,
    };
    const active = [
      target,
      {
        id: "a",
        status: "preparing",
        created_at: "2026-06-12T10:00:00Z",
        priority_bumped_at: null,
      },
    ];
    const recent = Array.from({ length: 10 }, () => ({
      status: "completed",
      created_at: "2026-06-12T04:00:00Z",
      ready_at: "2026-06-12T04:02:00Z",
      total_cents: 0,
      items: [],
    }));
    fromMock
      .mockReturnValueOnce(chain({ data: target, error: null }))
      .mockReturnValueOnce(chain({ data: active, error: null }))
      .mockReturnValueOnce(chain({ data: recent, error: null }))
      .mockReturnValueOnce(chain({ data: { vendor_id: "v1" }, error: null }))
      .mockReturnValueOnce(
        chain({
          data: {
            board_settings: {
              aging_min: 5,
              overdue_min: 10,
              sound_id: "chime",
              desktop_notify: false,
              undo_seconds: 4,
              daily_order_number_reset: false,
              show_wait_estimate: false,
              default_prep_minutes: null,
              ready_auto_clear_min: 3,
            },
          },
          error: null,
        }),
      );

    const res = await getWaitEstimate(BOOTH, ORDER, TOKEN);
    expect(res).toEqual({ seconds: null, ordersAhead: 1 });
  });

  it("ignores an unconfigured default_prep_minutes (no vendor row found)", async () => {
    const target = {
      id: "t",
      status: "pending",
      created_at: "2026-06-12T10:05:00Z",
      priority_bumped_at: null,
    };
    fromMock
      .mockReturnValueOnce(chain({ data: target, error: null }))
      .mockReturnValueOnce(chain({ data: [], error: null }))
      .mockReturnValueOnce(chain({ data: [], error: null }))
      .mockReturnValueOnce(chain({ data: null, error: null }));

    const res = await getWaitEstimate(BOOTH, ORDER, TOKEN);
    expect(res).toEqual({ seconds: null, ordersAhead: 0 });
  });

  it("excludes a pending-payment QR order from the active orders count", async () => {
    const orSpy = vi.fn();
    function chainWithOrSpy(result: { data: unknown; error: unknown }) {
      const obj = chain(result);
      const self = () => obj;
      obj.select = self;
      obj.eq = self;
      obj.in = self;
      obj.or = (arg: string) => {
        orSpy(arg);
        return obj;
      };
      obj.order = self;
      obj.maybeSingle = () => Promise.resolve(result);
      obj.then = (resolve: (v: typeof result) => void) =>
        Promise.resolve(result).then(resolve);
      return obj;
    }

    const target = {
      id: "t",
      status: "pending",
      created_at: "2026-06-12T10:05:00Z",
      priority_bumped_at: null,
    };
    const active = [target];
    const recent = Array.from({ length: 10 }, () => ({
      status: "completed",
      created_at: "2026-06-12T04:00:00Z",
      ready_at: "2026-06-12T04:02:00Z",
      total_cents: 0,
      items: [],
    }));
    fromMock
      .mockReturnValueOnce(chainWithOrSpy({ data: target, error: null }))
      .mockReturnValueOnce(chainWithOrSpy({ data: active, error: null }))
      .mockReturnValueOnce(chainWithOrSpy({ data: recent, error: null }));

    const res = await getWaitEstimate(BOOTH, ORDER, TOKEN);
    expect(orSpy).toHaveBeenCalledWith(
      "payment_status.neq.pending,source.neq.qr",
    );
    expect(res?.ordersAhead).toBe(0);
  });
});

const TARGET = {
  id: "target",
  status: "confirmed",
  created_at: "2026-07-18T10:05:00.000Z",
  priority_bumped_at: null,
};
const AHEAD = {
  id: "ahead",
  status: "confirmed",
  created_at: "2026-07-18T10:00:00.000Z",
  priority_bumped_at: null,
};
const RECENT = Array.from({ length: 10 }, () => ({
  status: "completed",
  created_at: "2026-07-18T09:00:00.000Z",
  ready_at: "2026-07-18T09:02:00.000Z",
}));

describe("pollOrder through customer_order_status", () => {
  const NOW = Date.parse("2026-07-18T12:00:00.000Z");
  const CUTOFF = "2026-07-18T00:00:00.000Z";

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("makes one call, passing the 12 hour cutoff", async () => {
    rpcMock.mockResolvedValue({ data: { status: "ready" }, error: null });
    expect(await pollOrder(BOOTH, ORDER, TOKEN, false)).toEqual({
      status: "ready",
    });
    expect(rpcMock).toHaveBeenCalledWith("customer_order_status", {
      p_booth_id: BOOTH,
      p_order_number: ORDER,
      p_token: TOKEN,
      p_include_estimate: false,
      p_active_since: CUTOFF,
    });
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("gives the same estimate from the RPC rows as from the table reads", async () => {
    rpcMock.mockResolvedValue({
      data: {
        status: "confirmed",
        target: TARGET,
        active: [AHEAD, TARGET],
        recent: RECENT,
        board_settings: {},
      },
      error: null,
    });
    const viaRpc = await pollOrder(BOOTH, ORDER, TOKEN, true);

    rpcMock.mockResolvedValue(MISSING);
    fromMock
      .mockReturnValueOnce(chain({ data: TARGET, error: null }))
      .mockReturnValueOnce(chain({ data: [AHEAD, TARGET], error: null }))
      .mockReturnValueOnce(chain({ data: RECENT, error: null }));
    const viaTables = await pollOrder(BOOTH, ORDER, TOKEN, true);

    expect(viaRpc).toEqual({
      status: "confirmed",
      wait: { seconds: 120, ordersAhead: 1 },
    });
    expect(viaTables).toEqual(viaRpc);
  });

  it("returns null for a token that matches no order", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });
    expect(await pollOrder(BOOTH, ORDER, TOKEN, true)).toBeNull();
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("reads the tables with the same cutoff when the function is missing, without logging", async () => {
    const errorSpy = vi.spyOn(console, "error");
    rpcMock.mockResolvedValue({ data: null, error: { code: "42883" } });
    fromMock
      .mockReturnValueOnce(chain({ data: TARGET, error: null }))
      .mockReturnValueOnce(chain({ data: [], error: null }))
      .mockReturnValueOnce(chain({ data: [], error: null }));
    expect(await pollOrder(BOOTH, ORDER, TOKEN, true)).toEqual({
      status: "confirmed",
      wait: { seconds: null, ordersAhead: 0 },
    });
    expect(readGteMock).toHaveBeenCalledWith("created_at", CUTOFF);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("treats any other error as a failed poll, not a fallback", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: "57014", message: "timeout" },
    });
    expect(await pollOrder(BOOTH, ORDER, TOKEN, false)).toBeNull();
    expect(fromMock).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith("pollOrder failed", "timeout");
  });

  const TIMEOUT = {
    data: null,
    error: { code: "57014", message: "timeout" },
  };

  it("asks for the status alone when the call with the estimate fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpcMock
      .mockResolvedValueOnce(TIMEOUT)
      .mockResolvedValueOnce({ data: { status: "ready" }, error: null });
    expect(await pollOrder(BOOTH, ORDER, TOKEN, true)).toEqual({
      status: "ready",
      wait: null,
    });
    expect(rpcMock.mock.calls.map((c) => c[1].p_include_estimate)).toEqual([
      true,
      false,
    ]);
    expect(rateLimitMockRef).toHaveBeenCalledTimes(1);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("returns null when the status call fails too", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    rpcMock.mockResolvedValue(TIMEOUT);
    expect(await pollOrder(BOOTH, ORDER, TOKEN, true)).toBeNull();
    expect(rpcMock).toHaveBeenCalledTimes(2);
    expect(errorSpy).toHaveBeenCalledWith(
      "pollOrder: status retry failed",
      "timeout",
    );
  });

  it("does not retry when the estimate was not asked for", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpcMock.mockResolvedValue(TIMEOUT);
    expect(await pollOrder(BOOTH, ORDER, TOKEN, false)).toBeNull();
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });

  it("keeps a good status when the estimate cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fromMock
      .mockReturnValueOnce(chain({ data: TARGET, error: null }))
      .mockReturnValueOnce(chain({ data: [], error: null }))
      .mockReturnValueOnce(chain({ data: null, error: { message: "x" } }));
    expect(await pollOrder(BOOTH, ORDER, TOKEN, true)).toEqual({
      status: "confirmed",
      wait: null,
    });
  });
});

// confirmArrival's write chain (update -> 4x eq -> select) doesn't fit the
// read-only chain() helper above, so this block layers its own from()
// implementation onto the shared createServiceClientMock via
// mockImplementation in its own beforeEach — the file-level beforeEach above
// still runs first each test (outer beforeEach before inner), and this
// describe is the last one in the file so it never leaks into the
// getOrderStatus/getWaitEstimate tests above. Mirrors payment-actions.test.ts's
// unclaimPayment mock shape exactly.
describe("confirmArrival", () => {
  const writeSelect2 = vi.fn();
  const reread2 = vi.fn();
  const boothRead2 = vi.fn();
  const writeEqMock = vi.fn();
  const writeInMock = vi.fn();
  // The order as it stands at the moment of the write. The update only matches
  // it when every filter does, as Postgres would.
  let row: Record<string, string>;
  const update2 = vi.fn(() => {
    const filters: ((r: Record<string, string>) => boolean)[] = [];
    const node = {
      eq: (column: string, value: string) => {
        writeEqMock(column, value);
        if (column in row) filters.push((r) => r[column] === value);
        return node;
      },
      in: (column: string, values: string[]) => {
        writeInMock(column, values);
        filters.push((r) => values.includes(r[column]));
        return node;
      },
      select: () => writeSelect2(filters.every((match) => match(row))),
    };
    return node;
  });
  const select2 = () => ({
    eq: () => ({ eq: () => ({ eq: () => ({ maybeSingle: reread2 }) }) }),
  });

  beforeEach(() => {
    createServiceClientMock.mockImplementation(() =>
      Promise.resolve({
        from: (...args: unknown[]) =>
          args[0] === "booths"
            ? { select: () => ({ eq: () => ({ maybeSingle: boothRead2 }) }) }
            : { update: update2, select: select2 },
      }),
    );
    update2.mockClear();
    writeEqMock.mockClear();
    writeInMock.mockClear();
    row = { status: "pending", payment_status: "not_required" };
    writeSelect2.mockReset().mockImplementation((matched: boolean) =>
      Promise.resolve({
        data: matched ? [{ id: "o1" }] : [],
        error: null,
      }),
    );
    reread2.mockReset().mockResolvedValue({ data: null });
    boothRead2
      .mockReset()
      .mockResolvedValue({ data: { requires_arrival_confirm: true } });
  });

  it("records arrival without starting a printing order", async () => {
    boothRead2.mockResolvedValue({
      data: { requires_arrival_confirm: true, print_enabled: true },
    });
    expect(await confirmArrival(BOOTH, ORDER, TOKEN)).toEqual({
      success: true,
    });
    expect(update2).toHaveBeenCalledWith({
      status: "confirmed",
      arrived_at: expect.any(String),
    });
  });

  it("starts a pending order (update runs, returns success)", async () => {
    const res = await confirmArrival(BOOTH, ORDER, TOKEN);
    expect(res).toEqual({ success: true });
    expect(update2).toHaveBeenCalledWith({
      status: "preparing",
      arrived_at: expect.any(String),
    });
    expect(writeEqMock.mock.calls).toEqual([
      ["booth_id", BOOTH],
      ["order_number", ORDER],
      ["access_token", TOKEN],
      ["status", "pending"],
    ]);
  });

  it("blocks when rate-limited and does not touch the DB", async () => {
    rateLimitMockRef.mockResolvedValue(false);
    const res = await confirmArrival(BOOTH, ORDER, TOKEN);
    expect(res).toEqual({
      success: false,
      error: "Too many attempts. Wait a moment.",
    });
    expect(update2).not.toHaveBeenCalled();
  });

  it("rejects an invalid booth id before creating the client", async () => {
    const res = await confirmArrival("not-a-uuid", ORDER, TOKEN);
    expect(res).toEqual({ success: false, error: "Invalid booth" });
    expect(update2).not.toHaveBeenCalled();
  });

  it("reports a failure when the update errors", async () => {
    writeSelect2.mockResolvedValue({ data: null, error: { message: "boom" } });
    const res = await confirmArrival(BOOTH, ORDER, TOKEN);
    expect(res).toEqual({
      success: false,
      error: "Could not start your order. Try again.",
    });
  });

  it("stays idempotent on a double-tap (0 rows, already preparing)", async () => {
    writeSelect2.mockResolvedValue({ data: [], error: null });
    reread2.mockResolvedValue({ data: { status: "preparing" } });
    const res = await confirmArrival(BOOTH, ORDER, TOKEN);
    expect(res).toEqual({ success: true });
  });

  it("reports a refresh when the order is not actually pending (0 rows)", async () => {
    writeSelect2.mockResolvedValue({ data: [], error: null });
    reread2.mockResolvedValue({ data: { status: "cancelled" } });
    const res = await confirmArrival(BOOTH, ORDER, TOKEN);
    expect(res).toEqual({
      success: false,
      error: "Could not start your order. Try again.",
    });
  });

  it("refuses on a booth that doesn't require arrival confirmation (no self-accept)", async () => {
    boothRead2.mockResolvedValue({
      data: { requires_arrival_confirm: false },
    });
    const res = await confirmArrival(BOOTH, ORDER, TOKEN);
    expect(res).toEqual({
      success: false,
      error: "Could not start your order. Try again.",
    });
    expect(update2).not.toHaveBeenCalled();
  });

  it.each(["confirmed", "not_required"])(
    "starts an order whose payment is %s",
    async (paymentStatus) => {
      row.payment_status = paymentStatus;
      expect(await confirmArrival(BOOTH, ORDER, TOKEN)).toEqual({
        success: true,
      });
    },
  );

  it.each(["claimed", "pending"])(
    "refuses an order whose payment is %s and says why",
    async (paymentStatus) => {
      row.payment_status = paymentStatus;
      reread2.mockResolvedValue({
        data: { status: "pending", payment_status: paymentStatus },
      });
      expect(await confirmArrival(BOOTH, ORDER, TOKEN)).toEqual({
        success: false,
        error:
          'The booth is checking your payment. You can tap "I\'m here" after that.',
      });
    },
  );

  it("filters the write itself on a verified payment, so an un-confirm cannot slip through", async () => {
    // Confirmed when the page was drawn, back to claimed by the time of the write.
    row.payment_status = "claimed";
    reread2.mockResolvedValue({
      data: { status: "pending", payment_status: "confirmed" },
    });
    const res = await confirmArrival(BOOTH, ORDER, TOKEN);
    expect(res.success).toBe(false);
    expect(writeInMock).toHaveBeenCalledWith("payment_status", [
      "confirmed",
      "not_required",
    ]);
  });

  it("stays idempotent when the vendor already started an unverified order", async () => {
    row = { status: "preparing", payment_status: "claimed" };
    reread2.mockResolvedValue({
      data: { status: "preparing", payment_status: "claimed" },
    });
    expect(await confirmArrival(BOOTH, ORDER, TOKEN)).toEqual({
      success: true,
    });
  });
});
