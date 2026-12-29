// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { useRealtimeOrders } from "./use-realtime-orders";
import type { BoardOrder } from "@/lib/types";

function order(overrides: Partial<BoardOrder> = {}): BoardOrder {
  return {
    id: "o1",
    booth_id: "b1",
    order_number: "0001",
    customer_name: "Priya",
    items: [{ menuItemId: "m1", name: "Flat White", quantity: 1 }],
    status: "preparing",
    total_cents: 550,
    discount_code: null,
    discount_cents: 0,
    discount_label: null,
    payment_status: "not_required",
    payment_method_kind: null,
    paid_at: null,
    print_status: "not_required",
    print_status_updated_at: null,
    created_at: "2026-06-12T04:00:00Z",
    ready_at: null,
    completed_at: null,
    updated_at: "2026-06-12T04:00:00Z",
    idempotency_key: null,
    priority_bumped_at: null,
    source: "qr",
    auto_completed: false,
    arrived_at: null,
    is_test: false,
    ...overrides,
  };
}

// A paged external response; the hook runs its actual reconciliation.
function makeOrdersQuery(result: { data: unknown; error: unknown }) {
  let afterId: string | null = null;
  const builder = {
    select: vi.fn(() => builder),
    in: vi.fn(() => builder),
    not: vi.fn(() => builder),
    order: vi.fn(() => {
      afterId = null;
      return builder;
    }),
    gt: vi.fn((_column: string, value: string) => {
      afterId = value;
      return builder;
    }),
    limit: vi.fn((size: number) =>
      Promise.resolve({
        ...result,
        data: Array.isArray(result.data)
          ? (result.data as BoardOrder[])
              .filter((row) => afterId === null || row.id > afterId)
              .slice(0, size)
          : result.data,
      }),
    ),
  };
  return builder;
}

let pgCallback: ((payload: unknown) => void) | undefined;
let statusCallback: ((status: string) => void) | undefined;
const mockFrom = vi.fn();
const removeChannel = vi.fn();

function makeChannel() {
  const channel = {
    on: vi.fn((_event: string, _filter: unknown, cb: typeof pgCallback) => {
      pgCallback = cb;
      return channel;
    }),
    subscribe: vi.fn((cb: typeof statusCallback) => {
      statusCallback = cb;
      return channel;
    }),
  };
  return channel;
}

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: mockFrom,
    channel: () => makeChannel(),
    removeChannel,
  }),
}));

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  pgCallback = undefined;
  statusCallback = undefined;
  mockFrom.mockReset();
  removeChannel.mockReset();
});

describe("useRealtimeOrders", () => {
  it("does not subscribe when there are no booths, and keeps the initial orders", () => {
    const { result } = renderHook(() => useRealtimeOrders([], [order()]));
    expect(result.current.orders).toEqual([order()]);
    expect(result.current.status).toBe("connecting");
    expect(pgCallback).toBeUndefined();
    expect(statusCallback).toBeUndefined();
  });

  it("reports which booth each change touched, and null after a resync", async () => {
    mockFrom.mockReturnValue(makeOrdersQuery({ data: [], error: null }));
    const onChange = vi.fn();
    renderHook(() => useRealtimeOrders(["b1"], [], onChange));
    await act(async () => statusCallback?.("SUBSCRIBED"));
    expect(onChange).toHaveBeenLastCalledWith(null);
    act(() =>
      pgCallback?.({
        eventType: "INSERT",
        new: order({ booth_id: "b1" }),
        old: {},
      }),
    );
    expect(onChange).toHaveBeenLastCalledWith("b1");
    act(() =>
      pgCallback?.({ eventType: "DELETE", new: {}, old: { id: "o1" } }),
    );
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("resyncs on the first SUBSCRIBED to recover orders placed during hydration", async () => {
    mockFrom.mockReturnValue(makeOrdersQuery({ data: [order()], error: null }));
    const { result } = renderHook(() => useRealtimeOrders(["b1"], []));
    act(() => statusCallback?.("SUBSCRIBED"));
    await waitFor(() => expect(result.current.status).toBe("connected"));
    await waitFor(() => expect(result.current.orders).toEqual([order()]));
  });

  it("drops stale active orders absent from the reconnect snapshot", async () => {
    mockFrom.mockReturnValue(makeOrdersQuery({ data: [order()], error: null }));
    const { result } = renderHook(() => useRealtimeOrders(["b1"], [order()]));
    await act(async () => statusCallback?.("SUBSCRIBED"));
    mockFrom.mockReturnValue(makeOrdersQuery({ data: [], error: null }));
    act(() => statusCallback?.("CLOSED"));
    await act(async () => statusCallback?.("SUBSCRIBED"));
    expect(result.current.orders).toEqual([]);
  });

  it("continues from the last id when an earlier page order completes", async () => {
    const a = order({ id: "a" });
    const b = order({ id: "b" });
    const query = makeOrdersQuery({ data: [b], error: null });
    query.limit.mockResolvedValueOnce({ data: [a], error: null });
    mockFrom.mockReturnValue(query);
    const { result } = renderHook(() => useRealtimeOrders(["b1"], [a, b]));
    await act(async () => statusCallback?.("SUBSCRIBED"));
    expect(query.gt).toHaveBeenCalledWith("id", "a");
    expect(result.current.orders.map((row) => row.id)).toContain("b");
  });

  it("preserves realtime inserts that arrive while a snapshot is pending", async () => {
    let resolve!: (value: { data: BoardOrder[]; error: null }) => void;
    const query = makeOrdersQuery({ data: [], error: null });
    query.limit.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    mockFrom.mockReturnValue(query);
    const { result } = renderHook(() => useRealtimeOrders(["b1"], []));
    act(() => statusCallback?.("SUBSCRIBED"));
    const inserted = order({ id: "o2" });
    act(() =>
      pgCallback?.({
        eventType: "INSERT",
        new: { ...inserted, access_token: "tok" },
        old: {},
      }),
    );
    await act(async () => resolve({ data: [], error: null }));
    expect(result.current.orders).toEqual([inserted]);
  });

  it("does not resurrect a realtime-deleted order from an in-flight snapshot", async () => {
    let resolve!: (value: { data: BoardOrder[]; error: null }) => void;
    const query = makeOrdersQuery({ data: [], error: null });
    query.limit.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    mockFrom.mockReturnValue(query);
    const { result } = renderHook(() => useRealtimeOrders(["b1"], [order()]));
    act(() => statusCallback?.("SUBSCRIBED"));
    act(() =>
      pgCallback?.({ eventType: "DELETE", new: {}, old: { id: "o1" } }),
    );
    await act(async () => resolve({ data: [order()], error: null }));
    expect(result.current.orders).toEqual([]);
  });

  it("keeps an update to an order whose insertion was missed before subscribing", async () => {
    let resolve!: (value: { data: BoardOrder[]; error: null }) => void;
    const query = makeOrdersQuery({ data: [], error: null });
    query.limit.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    mockFrom.mockReturnValue(query);
    const { result } = renderHook(() => useRealtimeOrders(["b1"], []));
    act(() => statusCallback?.("SUBSCRIBED"));
    const ready = order({
      status: "ready",
      updated_at: "2026-06-12T04:05:00Z",
    });
    act(() =>
      pgCallback?.({
        eventType: "UPDATE",
        new: { ...ready, access_token: "tok" },
        old: {},
      }),
    );
    await act(async () => resolve({ data: [order()], error: null }));
    expect(result.current.orders).toEqual([ready]);
  });

  it("applies a realtime INSERT", async () => {
    const { result } = renderHook(() => useRealtimeOrders(["b1"], []));
    const inserted = order({ id: "o2" });
    act(() =>
      pgCallback?.({
        eventType: "INSERT",
        new: { ...inserted, access_token: "tok" },
        old: {},
      }),
    );
    await waitFor(() =>
      expect(result.current.orders.map((o) => o.id)).toEqual(["o2"]),
    );
  });

  it("resyncs on a reconnect and keeps the newer of {local, snapshot} per id", async () => {
    // Local state already has a fresher update (e.g. an optimistic realtime
    // UPDATE) than what the resync snapshot returns — the merge must not
    // clobber it, per the hook's own documented invariant.
    const stale = order({ id: "o1", updated_at: "2026-06-12T04:00:00Z" });
    const fresh = order({
      id: "o1",
      status: "ready",
      updated_at: "2026-06-12T04:05:00Z",
    });
    mockFrom.mockReturnValue(
      makeOrdersQuery({
        data: [{ ...stale, access_token: "tok" }],
        error: null,
      }),
    );
    const { result } = renderHook(() => useRealtimeOrders(["b1"], [fresh]));

    // Initial connection and reconnect both reconcile.
    act(() => statusCallback?.("SUBSCRIBED"));
    await waitFor(() => expect(result.current.status).toBe("connected"));
    // Simulate a drop + reconnect: the second SUBSCRIBED triggers resync().
    act(() => statusCallback?.("CLOSED"));
    act(() => statusCallback?.("SUBSCRIBED"));

    await waitFor(() => expect(mockFrom).toHaveBeenCalled());
    await waitFor(() =>
      expect(result.current.orders.find((o) => o.id === "o1")?.status).toBe(
        "ready",
      ),
    );
  });

  it("marks disconnected on CHANNEL_ERROR", async () => {
    const { result } = renderHook(() => useRealtimeOrders(["b1"], []));
    act(() => statusCallback?.("CHANNEL_ERROR"));
    await waitFor(() => expect(result.current.status).toBe("disconnected"));
  });

  it("refetches the active orders when the browser comes back online", async () => {
    mockFrom.mockReturnValue(
      makeOrdersQuery({
        data: [{ ...order({ id: "missed" }), access_token: "t" }],
        error: null,
      }),
    );
    const { result } = renderHook(() => useRealtimeOrders(["b1"], []));
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => window.dispatchEvent(new Event("offline")));
    expect(result.current.online).toBe(false);
    expect(mockFrom).not.toHaveBeenCalled();

    onLine.mockReturnValue(true);
    act(() => window.dispatchEvent(new Event("online")));
    expect(result.current.online).toBe(true);
    await waitFor(() =>
      expect(result.current.orders.map((o) => o.id)).toContain("missed"),
    );
  });

  it("refetches when the tab becomes visible again, but not when it hides", async () => {
    mockFrom.mockReturnValue(makeOrdersQuery({ data: [], error: null }));
    renderHook(() => useRealtimeOrders(["b1"], []));
    const visibility = vi.spyOn(document, "visibilityState", "get");

    visibility.mockReturnValue("hidden");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(mockFrom).not.toHaveBeenCalled();

    visibility.mockReturnValue("visible");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(mockFrom).toHaveBeenCalled());
  });
});

describe("useRealtimeOrders fallback refetch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockFrom.mockReturnValue(makeOrdersQuery({ data: [], error: null }));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it("polls every 15 s while disconnected and stops on reconnect", async () => {
    renderHook(() => useRealtimeOrders(["b1"], []));
    await act(async () => statusCallback?.("CHANNEL_ERROR"));
    expect(mockFrom).not.toHaveBeenCalled();
    await tick(15_000);
    expect(mockFrom).toHaveBeenCalledTimes(1);
    await tick(15_000);
    expect(mockFrom).toHaveBeenCalledTimes(2);

    await act(async () => statusCallback?.("SUBSCRIBED"));
    mockFrom.mockClear();
    await tick(60_000);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("does not poll while the page is hidden", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    renderHook(() => useRealtimeOrders(["b1"], []));
    await act(async () => statusCallback?.("CLOSED"));
    await tick(45_000);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("does not start a poll while the previous one is still reading", async () => {
    const query = makeOrdersQuery({ data: [], error: null });
    query.limit.mockImplementation(() => new Promise(() => undefined));
    mockFrom.mockReturnValue(query);
    renderHook(() => useRealtimeOrders(["b1"], []));
    await act(async () => statusCallback?.("TIMED_OUT"));
    await tick(45_000);
    expect(mockFrom).toHaveBeenCalledTimes(1);
  });
});

describe("useRealtimeOrders fallback refetch after a stall", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps waiting for the newer read when a stalled one finally settles", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const settle: (() => void)[] = [];
    const query = makeOrdersQuery({ data: [], error: null });
    query.limit.mockImplementation(
      () =>
        new Promise((done) => {
          settle.push(() => done({ data: [], error: null }));
        }),
    );
    mockFrom.mockReturnValue(query);
    renderHook(() => useRealtimeOrders(["b1"], []));
    await act(async () => statusCallback?.("CHANNEL_ERROR"));

    // The first read hangs past the stall limit, so a second one starts.
    await act(() => vi.advanceTimersByTimeAsync(75_000));
    expect(mockFrom).toHaveBeenCalledTimes(2);
    await act(async () => settle[0]());
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(mockFrom).toHaveBeenCalledTimes(2);
  });
});

describe("useRealtimeOrders refreshed initial orders", () => {
  it("adds an order a router refresh brings in", () => {
    const first = [order()];
    const next = [order(), order({ id: "o2" })];
    const { result, rerender } = renderHook(
      ({ initial }) => useRealtimeOrders(["b1"], initial),
      { initialProps: { initial: first } },
    );
    rerender({ initial: next });
    expect(result.current.orders.map((o) => o.id).sort()).toEqual(["o1", "o2"]);
  });

  it("does not bring back a deleted order or undo a newer change", () => {
    const first = [order(), order({ id: "o2" })];
    const { result, rerender } = renderHook(
      ({ initial }) => useRealtimeOrders(["b1"], initial),
      { initialProps: { initial: first } },
    );
    act(() =>
      pgCallback?.({ eventType: "DELETE", new: {}, old: { id: "o1" } }),
    );
    act(() =>
      pgCallback?.({
        eventType: "UPDATE",
        new: order({
          id: "o2",
          status: "ready",
          updated_at: "2026-06-12T04:05:00Z",
        }),
        old: {},
      }),
    );
    rerender({ initial: [...first] });
    expect(result.current.orders.map((o) => [o.id, o.status])).toEqual([
      ["o2", "ready"],
    ]);
  });
});

describe("useRealtimeOrders synced", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockFrom.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is true once a read lands, and polls for one until then when asked", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockFrom.mockReturnValue(
      makeOrdersQuery({ data: null, error: { message: "down" } }),
    );
    const { result } = renderHook(() =>
      useRealtimeOrders(BOOTHS, NONE, undefined, { retryUntilSynced: true }),
    );
    await act(async () => statusCallback?.("SUBSCRIBED"));
    expect(result.current.synced).toBe(false);

    mockFrom.mockReturnValue(makeOrdersQuery({ data: [], error: null }));
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(result.current.synced).toBe(true);
    vi.restoreAllMocks();
  });
});

const BOOTHS = ["b1"];
const NONE: BoardOrder[] = [];

describe("useRealtimeOrders reads owed while the channel is healthy", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const reply = (data: BoardOrder[]) =>
    mockFrom.mockReturnValue(makeOrdersQuery({ data, error: null }));
  const fail = () =>
    mockFrom.mockReturnValue(
      makeOrdersQuery({ data: null, error: { message: "down" } }),
    );
  const advance = (ms: number) =>
    act(async () => vi.advanceTimersByTimeAsync(ms));
  const showTab = () =>
    act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

  // The order is on the board and the channel is up; it is then closed while
  // the tab is away, with no event reaching the hook.
  async function openBoard() {
    const initial = [order()];
    reply(initial);
    const view = renderHook(() => useRealtimeOrders(BOOTHS, initial));
    await act(async () => statusCallback?.("SUBSCRIBED"));
    mockFrom.mockClear();
    return view;
  }

  it("retries a failed refetch until one read lands, then stops", async () => {
    const { result } = await openBoard();
    fail();
    await showTab();
    expect(result.current.orders).toHaveLength(1);

    await advance(15_000);
    expect(mockFrom).toHaveBeenCalledTimes(2);

    reply([]);
    await advance(15_000);
    expect(result.current.orders).toEqual([]);
    expect(result.current.status).toBe("connected");

    mockFrom.mockClear();
    await advance(120_000);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("does not retry a failed refetch while the tab is hidden", async () => {
    const { result } = await openBoard();
    fail();
    await showTab();
    mockFrom.mockClear();
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    await advance(120_000);
    expect(mockFrom).not.toHaveBeenCalled();

    visibility.mockReturnValue("visible");
    reply([]);
    await advance(15_000);
    expect(result.current.orders).toEqual([]);
  });

  it("reads again when a refetch hangs", async () => {
    const { result } = await openBoard();
    const hung = makeOrdersQuery({ data: [], error: null });
    hung.limit.mockReturnValue(new Promise(() => {}));
    mockFrom.mockReturnValue(hung);
    await showTab();

    reply([]);
    await advance(59_000);
    expect(mockFrom).toHaveBeenCalledTimes(1);
    await advance(1_000);
    await advance(15_000);
    expect(result.current.orders).toEqual([]);

    mockFrom.mockClear();
    await advance(120_000);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("does not retry for a superseded read that fails late", async () => {
    await openBoard();
    let rejectSlow: (error: Error) => void = () => {};
    const slow = makeOrdersQuery({ data: [], error: null });
    slow.limit.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectSlow = reject;
      }),
    );
    mockFrom.mockReturnValue(slow);
    await showTab();
    reply([]);
    await showTab();
    mockFrom.mockClear();

    await act(async () => rejectSlow(new Error("late")));
    await advance(120_000);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  const unreadable = () =>
    act(async () =>
      pgCallback?.({
        eventType: "UPDATE",
        new: { id: "o1", status: "completed" },
        old: {},
      }),
    );

  // A read that stays open until the test lands it.
  function holdRead(data: BoardOrder[]) {
    let land: () => void = () => {};
    const query = makeOrdersQuery({ data, error: null });
    // Only the first page is held; the empty one after it ends the paging.
    query.limit
      .mockReturnValueOnce(
        new Promise((resolve) => {
          land = () => resolve({ data, error: null });
        }),
      )
      .mockResolvedValue({ data: [], error: null });
    mockFrom.mockReturnValue(query);
    return () => act(async () => land());
  }

  // No pgCallback call: the channel is up but the event never arrives.
  it("drops an order whose own completion sent no event", async () => {
    const { result } = await openBoard();
    reply([]);
    act(() => result.current.oweRead());
    expect(mockFrom).not.toHaveBeenCalled();

    await advance(15_000);
    expect(result.current.orders).toEqual([]);
    expect(result.current.status).toBe("connected");
    await advance(120_000);
    expect(mockFrom).toHaveBeenCalledTimes(1);
  });

  it("reads once for many actions landing together", async () => {
    const { result } = await openBoard();
    reply([]);
    for (let i = 0; i < 5; i++) {
      act(() => result.current.oweRead());
      await advance(1_000);
    }

    // Two steps, so React can stop the poll between them.
    await advance(15_000);
    await advance(120_000);
    expect(mockFrom).toHaveBeenCalledTimes(1);
  });

  it("still owes a read after one that started before the action", async () => {
    const { result } = await openBoard();
    const land = holdRead([order()]);
    await showTab();
    act(() => result.current.oweRead());
    await land();
    expect(result.current.orders).toHaveLength(1);

    reply([]);
    await advance(15_000);
    expect(result.current.orders).toEqual([]);
  });

  it("reads on the next poll when a change cannot be parsed", async () => {
    const { result } = await openBoard();
    reply([]);
    await unreadable();
    expect(mockFrom).not.toHaveBeenCalled();

    await advance(15_000);
    expect(result.current.orders).toEqual([]);
    await advance(120_000);
    expect(mockFrom).toHaveBeenCalledTimes(1);
  });

  it("keeps reads bounded and lands them under a burst of unreadable changes", async () => {
    const { result } = await openBoard();
    const query = makeOrdersQuery({ data: [], error: null });
    query.limit.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ data: [], error: null }), 20_000);
        }),
    );
    mockFrom.mockReturnValue(query);

    for (let second = 0; second < 90; second++) {
      await unreadable();
      await advance(1_000);
    }
    expect(result.current.orders).toEqual([]);
    expect(mockFrom.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it.each([
    ["a tab-visible read", showTab],
    [
      "a reconnect read",
      async () => {
        await act(async () => statusCallback?.("CHANNEL_ERROR"));
        await act(async () => statusCallback?.("SUBSCRIBED"));
      },
    ],
  ])(
    "reads once more after %s that a change arrived during",
    async (_name, startRead) => {
      const { result } = await openBoard();
      const land = holdRead([order()]);
      await startRead();
      await unreadable();
      await land();
      expect(result.current.orders).toHaveLength(1);

      reply([]);
      mockFrom.mockClear();
      await advance(15_000);
      expect(result.current.orders).toEqual([]);
      await advance(120_000);
      expect(mockFrom).toHaveBeenCalledTimes(1);
    },
  );

  it("does not read for unreadable changes while the tab is hidden", async () => {
    await openBoard();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await unreadable();
    await unreadable();
    await advance(120_000);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("reads the new booths when the filter changes while a read is owed", async () => {
    const first = [order()];
    const second = [order({ id: "o2", booth_id: "b2" })];
    reply(first);
    const { result, rerender } = renderHook(
      ({ booths }) => useRealtimeOrders(booths, first),
      { initialProps: { booths: BOOTHS } },
    );
    await act(async () => statusCallback?.("SUBSCRIBED"));
    fail();
    await showTab();
    const landOld = holdRead(first);
    await showTab();

    const query = makeOrdersQuery({ data: second, error: null });
    mockFrom.mockReturnValue(query);
    mockFrom.mockClear();
    rerender({ booths: ["b2"] });
    await advance(15_000);
    expect(query.in).toHaveBeenCalledWith("booth_id", ["b2"]);
    expect(result.current.orders).toEqual(second);

    mockFrom.mockClear();
    await landOld();
    await advance(120_000);
    expect(result.current.orders).toEqual(second);
    expect(mockFrom).not.toHaveBeenCalled();
  });
});
