// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@merqo/ui/primitives";
import { toast } from "sonner";
import { fireNewOrderNotification, playSound } from "@/lib/order-alerts";
import { DEFAULT_BOARD_SETTINGS } from "@/lib/types";
import type { BoardOrder, BoardSettings } from "@/lib/types";
import { resolveAlertNumbers } from "./alert-number-actions";
import { NewOrderAlertsProvider } from "./new-order-alerts-provider";
import { RealtimeOrderBoard } from "./realtime-order-board";
import type { OrderAlerter } from "./use-new-order-alerts";
import { useOrderAlertsContext } from "./new-order-alerts-context";

type Channel = {
  filter: string;
  emit: (payload: unknown) => void;
  status: (status: string) => void;
  removed: boolean;
};
const db = vi.hoisted(() => ({
  channels: [] as Channel[],
  rows: [] as unknown[],
  reads: 0,
  // Set to hold reads back, or to fail them.
  read: undefined as (() => Promise<unknown>) | undefined,
  segment: null as string | null,
  authEvent: undefined as ((event: string) => void) | undefined,
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (cb: (event: string) => void) => {
        db.authEvent = cb;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
    rpc: vi.fn(async () => ({ data: 0, error: null })),
    from: () => {
      const query = {
        select: () => query,
        in: () => query,
        not: () => query,
        order: () => query,
        gt: () => ({
          limit: () => Promise.resolve({ data: [], error: null }),
        }),
        limit: () => {
          db.reads += 1;
          return db.read?.() ?? Promise.resolve({ data: db.rows, error: null });
        },
      };
      return query;
    },
    channel: () => {
      const channel = { removed: false } as Channel;
      const api = {
        channel,
        on: (
          _event: string,
          config: { filter: string },
          cb: (p: unknown) => void,
        ) => {
          channel.filter = config.filter;
          channel.emit = cb;
          return api;
        },
        subscribe: (cb: (status: string) => void) => {
          channel.status = cb;
          db.channels.push(channel);
          return api;
        },
      };
      return api;
    },
    removeChannel: (api: { channel: Channel }) => {
      api.channel.removed = true;
    },
  }),
}));
vi.mock("@/lib/order-alerts", () => ({
  playSound: vi.fn(async () => true),
  fireNewOrderNotification: vi.fn(async () => undefined),
  isAudioSuspended: () => false,
  resumeAudio: vi.fn(),
  watchAudioState: () => () => undefined,
  unlockAudio: vi.fn(),
}));
vi.mock("./alert-number-actions", () => ({
  resolveAlertNumbers: vi.fn(async () => ({})),
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSelectedLayoutSegment: () => db.segment,
}));
vi.mock("./booths/actions", () => ({
  setBoothActive: vi.fn(),
  startNewService: vi.fn(),
}));
vi.mock("./walkup-menu-actions", () => ({ getWalkupMenu: vi.fn() }));
vi.mock("./walkup-actions", () => ({ placeWalkupOrder: vi.fn() }));
vi.mock("./order-sweep-actions", () => ({
  checkPendingPayments: vi.fn(async () => undefined),
  sweepPreparingOrders: vi.fn(async () => undefined),
  sweepReadyOrders: vi.fn(async () => undefined),
}));
vi.mock("./order-advance-actions", () => ({
  advanceOrder: vi.fn(),
  advanceOrders: vi.fn(),
}));

const BOOTH = "22222222-2222-4222-8222-222222222222";
const ID1 = "11111111-1111-4111-8111-111111111111";
const ID2 = "33333333-3333-4333-8333-333333333333";

function order(
  id: string,
  orderNumber: string | null,
  overrides: Partial<BoardOrder> = {},
): BoardOrder {
  return {
    id,
    booth_id: BOOTH,
    order_number: orderNumber,
    customer_name: "Priya",
    items: [],
    status: "pending",
    total_cents: 500,
    discount_code: null,
    discount_cents: 0,
    discount_label: null,
    payment_status: "pending",
    payment_method_kind: null,
    paid_at: null,
    print_status: "not_required",
    print_status_updated_at: "2026-06-12T12:00:00+00:00",
    ready_at: null,
    completed_at: null,
    created_at: "2026-06-12T12:00:00+00:00",
    updated_at: "2026-06-12T12:00:00+00:00",
    idempotency_key: null,
    priority_bumped_at: null,
    source: "qr",
    auto_completed: false,
    arrived_at: null,
    is_test: false,
    ...overrides,
  };
}
const first = order(ID1, "0001");
const second = order(ID2, "0002");

const probe = {} as { alerter: OrderAlerter };
function Probe() {
  const { alerter } = useOrderAlertsContext();
  useEffect(() => {
    probe.alerter = alerter;
  }, [alerter]);
  return null;
}

const booths = [{ id: BOOTH, name: "Kopi Corner" }];

function app(
  page: "board" | "loading" | "other",
  {
    settings = DEFAULT_BOARD_SETTINGS,
    initialOrders = [] as BoardOrder[],
  } = {},
) {
  db.segment = page === "other" ? "settings" : null;
  return (
    <TooltipProvider>
      <NewOrderAlertsProvider booths={booths} boardSettings={settings}>
        <Probe />
        {page === "board" ? (
          <RealtimeOrderBoard
            booths={[
              {
                id: BOOTH,
                name: "Kopi Corner",
                is_active: true,
                open: true,
                over_limit: false,
              },
            ]}
            initialOrders={initialOrders}
            boardSettings={settings}
          />
        ) : (
          <p>{page}</p>
        )}
      </NewOrderAlertsProvider>
    </TooltipProvider>
  );
}

const open = () => db.channels.filter((c) => !c.removed);
const settle = () => act(() => vi.advanceTimersByTimeAsync(1));
// The one open channel reports in, which reads the current rows.
async function connect() {
  await settle();
  await act(async () => open().at(-1)!.status("SUBSCRIBED"));
  await settle();
}
const insert = async (row: BoardOrder) => {
  await act(async () =>
    open().at(-1)!.emit({ eventType: "INSERT", new: row, old: {} }),
  );
  await settle();
};
const toasts = () => vi.mocked(toast).mock.calls.map(([message]) => message);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  db.channels = [];
  db.rows = [];
  db.reads = 0;
  db.read = undefined;
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("NewOrderAlertsProvider", () => {
  it("leaves the subscribing to the board while it is on screen", async () => {
    render(app("board"));
    await settle();
    expect(db.channels).toHaveLength(1);
  });

  it("does not subscribe on the board page while the board is still loading", async () => {
    const view = render(app("loading"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(db.channels).toHaveLength(0);
    expect(db.reads).toBe(0);

    view.rerender(app("board"));
    await connect();
    expect(db.channels).toHaveLength(1);
    expect(db.reads).toBe(1);
  });

  it("alerts an order inserted while the first read is pending", async () => {
    let finish!: (value: unknown) => void;
    db.read = () => new Promise((resolve) => (finish = resolve));
    render(app("other"));
    await connect();
    await insert(second);
    expect(toasts()).toEqual(["New order #0002 · Priya"]);

    db.read = undefined;
    await act(async () => finish({ data: [first], error: null }));
    await settle();
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("alerts orders that arrive while the first read has failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.read = () => Promise.resolve({ data: null, error: { message: "down" } });
    render(app("other"));
    await connect();
    await insert(order(ID2, null));
    expect(playSound).not.toHaveBeenCalled();
    // The update that first numbers a pay-first order.
    await act(async () =>
      open()
        .at(-1)!
        .emit({ eventType: "UPDATE", new: second, old: { id: ID2 } }),
    );
    await settle();
    expect(toasts()).toEqual(["New order #0002 · Priya"]);

    db.read = undefined;
    db.rows = [first, second];
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it("shows the permanent number when the lookup never answers", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    vi.mocked(resolveAlertNumbers).mockReturnValueOnce(new Promise(() => {}));
    render(
      app("other", {
        settings: {
          ...DEFAULT_BOARD_SETTINGS,
          daily_order_number_reset: true,
        },
      }),
    );
    await connect();
    await insert(order(ID1, "0231"));
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(toast).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(toasts()).toEqual(["New order #0231 · Priya"]);
  });

  it("takes the first snapshot away from the board as read, then alerts", async () => {
    db.rows = [first];
    render(app("other"));
    await connect();
    expect(open()).toHaveLength(1);
    expect(open()[0].filter).toBe(`booth_id=in.(${BOOTH})`);
    expect(playSound).not.toHaveBeenCalled();

    await insert(second);
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(toasts()).toEqual(["New order #0002 · Priya"]);
    expect(router.refresh).not.toHaveBeenCalled();

    const [, options] = vi.mocked(toast).mock.calls[0] as unknown as [
      string,
      { action: { onClick: () => void } },
    ];
    options.action.onClick();
    expect(router.push).toHaveBeenCalledWith("/dashboard");
  });

  it("alerts a pay-first order only once it has a number", async () => {
    render(app("other"));
    await connect();
    await insert(order(ID1, null));
    expect(playSound).not.toHaveBeenCalled();
    await insert(order(ID1, "0001", { is_test: true }));
    expect(playSound).toHaveBeenCalledTimes(1);
  });

  it("neither repeats nor loses an alert from board to page to board", async () => {
    db.rows = [first];
    const view = render(app("board", { initialOrders: [first] }));
    await connect();
    expect(playSound).not.toHaveBeenCalled();

    // Arrives in the gap before the other page's first read.
    db.rows = [first, second];
    view.rerender(app("other"));
    await connect();
    expect(open()).toHaveLength(1);
    expect(toasts()).toEqual(["New order #0002 · Priya"]);

    view.rerender(app("board", { initialOrders: [first, second] }));
    await connect();
    expect(open()).toHaveLength(1);
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("alerts on the board for an order no page has announced yet", async () => {
    const view = render(app("other"));
    await connect();
    view.rerender(app("board", { initialOrders: [first] }));
    await settle();
    expect(toasts()).toEqual(["New order #001 · Priya"]);
  });

  it("uses the daily number away from the board, with the current sound settings", async () => {
    const settings: BoardSettings = {
      ...DEFAULT_BOARD_SETTINGS,
      daily_order_number_reset: true,
      sound_id: "bell",
      desktop_notify: true,
    };
    vi.mocked(resolveAlertNumbers).mockResolvedValueOnce({ [ID1]: "0007" });
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    render(app("other", { settings }));
    await connect();
    await insert(order(ID1, "0231"));
    expect(resolveAlertNumbers).toHaveBeenCalledWith([ID1]);
    expect(playSound).toHaveBeenCalledWith("bell");
    expect(toasts()).toEqual(["New order #0007 · Priya"]);
    expect(fireNewOrderNotification).toHaveBeenCalledWith(
      "Kopi Corner",
      "0007",
    );
    hidden.mockRestore();
  });

  it("falls back to the permanent number when the lookup fails", async () => {
    vi.mocked(resolveAlertNumbers).mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    render(
      app("other", {
        settings: {
          ...DEFAULT_BOARD_SETTINGS,
          daily_order_number_reset: true,
        },
      }),
    );
    await connect();
    await insert(order(ID1, "0231"));
    expect(toasts()).toEqual(["New order #0231 · Priya"]);
  });

  it("stays silent for this device's walk-up after leaving the board", async () => {
    const view = render(app("board"));
    await connect();
    act(() => probe.alerter.walkupPlacing());
    view.rerender(app("other"));
    await connect();
    await insert(order(ID1, "0001", { source: "walkup" }));
    act(() => probe.alerter.walkupPlaced(BOOTH, "0001"));
    expect(playSound).not.toHaveBeenCalled();
  });

  it("restores the current page's title after the away badge", async () => {
    let hidden = false;
    const spy = vi
      .spyOn(document, "hidden", "get")
      .mockImplementation(() => hidden);
    document.title = "Orders";
    render(app("other"));
    await connect();
    document.title = "Settings";
    hidden = true;
    await insert(first);
    expect(document.title).toBe("(1) New orders · QKit");

    hidden = false;
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(document.title).toBe("Settings");
    spy.mockRestore();
  });

  it("stops listening on sign-out and on unmount", async () => {
    const view = render(app("other"));
    await connect();
    act(() => db.authEvent!("SIGNED_OUT"));
    expect(open()).toHaveLength(0);

    view.unmount();
    render(app("other")).unmount();
    await settle();
    expect(open()).toHaveLength(0);
  });
});
