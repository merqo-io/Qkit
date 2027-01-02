// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import { renderWithAlerts as render } from "./alerts.fixtures";
import userEvent from "@testing-library/user-event";
import { RealtimeOrderBoard } from "./realtime-order-board";
import { TooltipProvider } from "@merqo/ui/primitives";

import { toggleBoothActive } from "./booths/actions";
import { getWalkupMenu } from "./walkup-menu-actions";
import { placeWalkupOrder } from "./walkup-actions";
import { advanceOrder, revertOrderAdvance } from "./order-advance-actions";
import { decidePayment } from "./payment-check-actions";
import { toast } from "sonner";
import { playSound } from "@/lib/order-alerts";
import { DEFAULT_BOARD_SETTINGS } from "@/lib/types";
import type { BoardOrder } from "@/lib/types";
import type { NumberingBaselines } from "@/lib/numbering-baselines";
import { startNewService } from "./booths/actions";

function order(overrides: Partial<BoardOrder> = {}): BoardOrder {
  return {
    id: overrides.id ?? "o1",
    booth_id: overrides.booth_id ?? "b1",
    order_number: overrides.order_number ?? "0001",
    customer_name: overrides.customer_name ?? "Priya",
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
    ...overrides,
  };
}

// The board renders via useRealtimeOrders, which opens a Supabase realtime
// channel — stub it out to a no-op so the hook just echoes initialOrders.
// The postgres_changes handler is captured so a test can push an order event,
// and rpc answers the item count's booth_cups_today re-read.
const realtime = vi.hoisted(() => ({
  emit: undefined as ((payload: unknown) => void) | undefined,
  rpc: vi.fn(),
}));
vi.mock("@/lib/order-alerts", () => ({
  playSound: vi.fn(async () => true),
  fireNewOrderNotification: vi.fn(async () => undefined),
  isAudioSuspended: () => false,
  watchAudioState: () => () => undefined,
  unlockAudio: vi.fn(),
  resumeAudio: vi.fn(),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: realtime.rpc,
    from: () => ({
      select: () => ({
        in: () => ({
          not: () => ({
            order: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      }),
    }),
    channel: () => ({
      on: (_event: string, _filter: unknown, cb: (p: unknown) => void) => {
        realtime.emit = cb;
        return {
          on: () => ({ subscribe: () => ({}) }),
          subscribe: () => ({}),
        };
      },
      subscribe: () => ({}),
    }),
    removeChannel: () => {},
  }),
}));

vi.mock("./alert-number-actions", () => ({
  resolveAlertNumbers: vi.fn(async () => ({})),
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: vi.fn(),
    success: vi.fn(),
    dismiss: vi.fn(),
  }),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("./booths/actions", () => ({
  toggleBoothActive: vi.fn(),
  startNewService: vi.fn(),
}));
vi.mock("./walkup-menu-actions", () => ({ getWalkupMenu: vi.fn() }));
vi.mock("./walkup-actions", () => ({ placeWalkupOrder: vi.fn() }));
vi.mock("./print-reconcile-actions", () => ({
  reconcilePrintStatuses: vi.fn(),
}));
vi.mock("./order-sweep-actions", () => ({
  sweepReadyOrders: vi.fn(),
  sweepAbandonedPayments: vi.fn(),
  reconcilePayments: vi.fn(),
}));
vi.mock("./payment-check-actions", () => ({
  loadPaymentCheck: vi.fn(async () => ({
    success: true,
    check: {
      state: "review",
      status: "claimed",
      amountCents: 550,
      proofUrl: null,
      amountMatch: null,
      warning: null,
    },
  })),
  decidePayment: vi.fn(async () => ({
    success: false,
    error: "Could not reach PayKit. Try again.",
  })),
}));
vi.mock("./order-advance-actions", () => ({
  advanceOrder: vi.fn(),
  revertOrderAdvance: vi.fn(),
}));

const BOOTHS = [{ id: "b1", name: "Kopi Corner", is_active: true, open: true }];

// OrderCard emphasizes the order number's trailing digit in its own <span>
// (see splitTrailingDigit), so its text is split across elements — a plain
// string/regex getByText can't match that (TRL's own hint: use a function
// matcher). Always pass with { selector: "h3" } (ORDER_NUMBER_OPTS below) so
// the (identical-text) wrapping <div> around it isn't also a match.
function byOrderNumber(pattern: string | RegExp) {
  return (_content: string, element: Element | null) => {
    const text = element?.textContent ?? "";
    return typeof pattern === "string" ? text === pattern : pattern.test(text);
  };
}
const ORDER_NUMBER_OPTS = { selector: "h3" };

// DEFAULT_BOARD_SETTINGS has daily_order_number_reset on (migration 0067 turned
// it on vendor-wide), but the board only rebases orders placed today, matching
// the server-side baseline query. order()'s default created_at is an earlier
// day, so those cards show the raw order_number (#0001); the daily-reset tests
// below pass today's timestamp, or a baseline, to see a rank (#001).

// The board drops orders placed before the SGT start of day, so tests that
// build timestamps from "now" would fail in the first minutes after SGT
// midnight. Only Date is faked so waitFor and the realtime mocks keep real timers.
const PINNED_NOW = new Date("2026-10-11T04:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(PINNED_NOW);
  vi.clearAllMocks();
  vi.mocked(toggleBoothActive).mockResolvedValue({ success: true });
  vi.mocked(advanceOrder).mockResolvedValue({ success: true, status: "ready" });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("RealtimeOrderBoard sort toggle", () => {
  it("defaults to earliest-first and re-sorts to latest-first on click", async () => {
    const user = userEvent.setup();
    const orders = [
      order({
        id: "old",
        order_number: "0001",
        created_at: "2026-06-12T04:00:00Z",
      }),
      order({
        id: "new",
        order_number: "0002",
        created_at: "2026-06-12T04:05:00Z",
      }),
    ];
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={orders}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    const numbersInOrder = () =>
      screen
        .getAllByText(byOrderNumber(/^#000[12]$/), ORDER_NUMBER_OPTS)
        .map((el) => el.textContent);

    expect(numbersInOrder()).toEqual(["#0001", "#0002"]);
    expect(
      screen.getByRole("radio", { name: "Earliest", checked: true }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Latest" }));

    expect(numbersInOrder()).toEqual(["#0002", "#0001"]);
    expect(
      screen.getByRole("radio", { name: "Latest", checked: true }),
    ).toBeInTheDocument();
  });
});

describe("RealtimeOrderBoard offline banner", () => {
  it("shows the offline notice on an offline event and clears it when back online", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.queryByText(/You're offline/)).not.toBeInTheDocument();
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => window.dispatchEvent(new Event("offline")));
    expect(screen.getByText(/You're offline/)).toBeInTheDocument();
    onLine.mockReturnValue(true);
    act(() => window.dispatchEvent(new Event("online")));
    expect(screen.queryByText(/You're offline/)).not.toBeInTheDocument();
  });
});

describe("RealtimeOrderBoard daily order-number reset", () => {
  it("shows the real order_number when no baseline is supplied", () => {
    // The component itself only reacts to dailyOrderNumberBaselines being
    // populated — whether to fetch/pass one at all is decided server-side
    // (page.tsx) from boardSettings.daily_order_number_reset, so this covers
    // "no baseline" regardless of that flag's value.
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[order({ order_number: "0847" })]}
        boardSettings={{
          ...DEFAULT_BOARD_SETTINGS,
          daily_order_number_reset: false,
        }}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByText(byOrderNumber("#0847"), ORDER_NUMBER_OPTS),
    ).toBeInTheDocument();
  });

  const TODAY = PINNED_NOW.toISOString();

  it("derives its own baseline when the board was opened before the day's first order", () => {
    // The server page has no baseline to send for a booth with no order yet
    // (staff open the board while setting up, which is the normal case at an
    // event). The board must still show the daily rank the customer's status
    // page, the TV display and the printed label each compute per request.
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ id: "b", order_number: "0848", created_at: TODAY }),
          order({ id: "a", order_number: "0847", created_at: TODAY }),
          order({ id: "none", order_number: null, created_at: TODAY }),
        ]}
        boardSettings={{
          ...DEFAULT_BOARD_SETTINGS,
          daily_order_number_reset: true,
        }}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByText(byOrderNumber("#001"), ORDER_NUMBER_OPTS),
    ).toBeInTheDocument();
    expect(
      screen.getByText(byOrderNumber("#002"), ORDER_NUMBER_OPTS),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(byOrderNumber("#0847"), ORDER_NUMBER_OPTS),
    ).not.toBeInTheDocument();
  });

  it("ignores an order carried over from an earlier day", () => {
    // Its permanent number is what the customer's status page, the TV display
    // and the printed label all show for it, since none of them can rebase an
    // order that predates today's first.
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({
            id: "yesterday",
            order_number: "0002",
            created_at: "2026-06-12T04:00:00Z",
          }),
        ]}
        boardSettings={{
          ...DEFAULT_BOARD_SETTINGS,
          daily_order_number_reset: true,
        }}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByText(byOrderNumber("#0002"), ORDER_NUMBER_OPTS),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(byOrderNumber("#001"), ORDER_NUMBER_OPTS),
    ).not.toBeInTheDocument();
  });

  it("keeps the number an open order showed before a mid-day Start new service", () => {
    const before = new Date(Date.now() - 20 * 60_000).toISOString();
    const restart = new Date(Date.now() - 10 * 60_000).toISOString();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ id: "old", order_number: "0010", created_at: before }),
          order({ id: "new", order_number: "0011", created_at: TODAY }),
        ]}
        boardSettings={{
          ...DEFAULT_BOARD_SETTINGS,
          daily_order_number_reset: true,
        }}
        serviceStarts={{ b1: [restart] }}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getAllByText(byOrderNumber("#001"), ORDER_NUMBER_OPTS),
    ).toHaveLength(2);
    expect(
      screen.queryByText(byOrderNumber("#0010"), ORDER_NUMBER_OPTS),
    ).not.toBeInTheDocument();
  });

  it("ranks an order after the restart from the service baseline when the server supplied both", () => {
    const restart = new Date(Date.now() - 10 * 60_000).toISOString();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({
            id: "old",
            order_number: "0010",
            created_at: new Date(Date.now() - 20 * 60_000).toISOString(),
          }),
          order({ id: "new", order_number: "0013", created_at: TODAY }),
        ]}
        boardSettings={{
          ...DEFAULT_BOARD_SETTINGS,
          daily_order_number_reset: true,
        }}
        dailyOrderNumberBaselines={{
          b1: { day: "0008", services: [{ start: restart, baseline: "0012" }] },
        }}
        serviceStarts={{ b1: [restart] }}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByText(byOrderNumber("#003"), ORDER_NUMBER_OPTS),
    ).toBeInTheDocument();
    expect(
      screen.getByText(byOrderNumber("#002"), ORDER_NUMBER_OPTS),
    ).toBeInTheDocument();
  });

  it("derives a baseline per booth, not one across booths", () => {
    render(
      <RealtimeOrderBoard
        booths={[
          ...BOOTHS,
          { id: "b2", name: "Teh Tarik Stand", is_active: true, open: true },
        ]}
        initialOrders={[
          order({
            id: "a",
            booth_id: "b1",
            order_number: "0847",
            created_at: TODAY,
          }),
          order({
            id: "b",
            booth_id: "b2",
            order_number: "0901",
            created_at: TODAY,
          }),
        ]}
        boardSettings={{
          ...DEFAULT_BOARD_SETTINGS,
          daily_order_number_reset: true,
        }}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getAllByText(byOrderNumber("#001"), ORDER_NUMBER_OPTS),
    ).toHaveLength(2);
  });

  it("shows the daily-reset display number when a baseline is supplied", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ order_number: "0847", created_at: PINNED_NOW.toISOString() }),
        ]}
        boardSettings={{
          ...DEFAULT_BOARD_SETTINGS,
          daily_order_number_reset: true,
        }}
        dailyOrderNumberBaselines={{ b1: { day: "0845", services: [] } }}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByText(byOrderNumber("#003"), ORDER_NUMBER_OPTS),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(byOrderNumber("#0847"), ORDER_NUMBER_OPTS),
    ).not.toBeInTheDocument();
  });
});

describe("RealtimeOrderBoard phone section switcher", () => {
  function twoSections() {
    return [
      order({ id: "in", order_number: "0020", status: "pending" }),
      order({ id: "acc", order_number: "0021", status: "preparing" }),
    ];
  }

  it("keeps an arrived order in Incoming until vendor Start", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ id: "arrived", status: "confirmed" }),
          order({ id: "waiting", status: "pending" }),
          order({ id: "making", status: "preparing" }),
        ]}
        boardSettings={{ ...DEFAULT_BOARD_SETTINGS, show_ready_column: true }}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByRole("radio", { name: "Incoming (2)" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /start all/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: "Preparing (1)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: "Ready (0)" }),
    ).toBeInTheDocument();
  });

  it("offers all three sections with their counts, so neither can be missed", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={twoSections()}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByRole("radio", { name: "Incoming (1)" })).toBeChecked();
    expect(
      screen.getByRole("radio", { name: "Preparing (1)" }),
    ).not.toBeChecked();
  });

  it("switches which section a phone shows", async () => {
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={twoSections()}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    await user.click(screen.getByRole("radio", { name: "Preparing (1)" }));
    expect(screen.getByRole("radio", { name: "Preparing (1)" })).toBeChecked();
  });

  it("keeps all three sections on offer when only one has orders", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[order({ id: "in", status: "pending" })]}
        boardSettings={{ ...DEFAULT_BOARD_SETTINGS, show_ready_column: true }}
      />,
      { wrapper: TooltipProvider },
    );
    const group = screen.getByRole("radiogroup", {
      name: "Which orders to show",
    });
    expect(within(group).getAllByRole("radio")).toHaveLength(3);
  });
});

describe("RealtimeOrderBoard passed-over orders", () => {
  // A barista calls a number across a noisy counter, nobody marks it, and a
  // later order goes out first (Kessie's AAR, issue #5).
  it("flags an order a later one has already passed", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({
            id: "ten",
            order_number: "0010",
            status: "preparing",
            created_at: "2026-10-06T04:10:00Z",
          }),
          order({
            id: "fifteen",
            order_number: "0015",
            status: "ready",
            created_at: "2026-10-06T04:15:00Z",
          }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getAllByText("A later order is done")).toHaveLength(1);
  });

  it("flags nothing while the queue is served in order", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({
            id: "ten",
            order_number: "0010",
            status: "ready",
            created_at: "2026-10-06T04:10:00Z",
          }),
          order({
            id: "fifteen",
            order_number: "0015",
            status: "preparing",
            created_at: "2026-10-06T04:15:00Z",
          }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.queryByText("A later order is done")).not.toBeInTheDocument();
  });
});

describe("RealtimeOrderBoard cup cap counter", () => {
  it("shows items sold against the booth's cap", () => {
    render(
      <RealtimeOrderBoard
        booths={[{ ...BOOTHS[0], daily_cup_cap: 200, cups_today: 132 }]}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByText("132/200 items")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /start a new service for/i }),
    ).toBeInTheDocument();
  });

  it("shows nothing for a booth with no cap", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.queryByText(/\d items$/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /start a new service for/i }),
    ).not.toBeInTheDocument();
  });

  it("re-reads the count when a new order arrives, without a reload", async () => {
    realtime.rpc.mockResolvedValue({ data: 133, error: null });
    render(
      <RealtimeOrderBoard
        booths={[{ ...BOOTHS[0], daily_cup_cap: 200, cups_today: 132 }]}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByText("132/200 items")).toBeInTheDocument();
    act(() =>
      realtime.emit?.({
        eventType: "INSERT",
        new: order({ id: "o9", order_number: "0009" }),
        old: {},
      }),
    );
    expect(await screen.findByText("133/200 items")).toBeInTheDocument();
    expect(realtime.rpc).toHaveBeenCalledExactlyOnceWith("booth_cups_today", {
      p_booth_id: "b1",
    });
  });

  it("re-reads the count when an order is cancelled", async () => {
    realtime.rpc.mockResolvedValue({ data: 131, error: null });
    const placed = order({ id: "o9", order_number: "0009" });
    render(
      <RealtimeOrderBoard
        booths={[{ ...BOOTHS[0], daily_cup_cap: 200, cups_today: 132 }]}
        initialOrders={[placed]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    act(() =>
      realtime.emit?.({
        eventType: "UPDATE",
        new: {
          ...placed,
          status: "cancelled",
          updated_at: "2026-06-12T04:05:00Z",
        },
        old: {},
      }),
    );
    expect(await screen.findByText("131/200 items")).toBeInTheDocument();
  });

  it("gives way to a fresh server count after Start new service refreshes", async () => {
    realtime.rpc.mockResolvedValue({ data: 133, error: null });
    const props = {
      initialOrders: [],
      boardSettings: DEFAULT_BOARD_SETTINGS,
    };
    const { rerender } = render(
      <RealtimeOrderBoard
        booths={[{ ...BOOTHS[0], daily_cup_cap: 200, cups_today: 132 }]}
        {...props}
      />,
      { wrapper: TooltipProvider },
    );
    act(() => realtime.emit?.({ eventType: "INSERT", new: order(), old: {} }));
    expect(await screen.findByText("133/200 items")).toBeInTheDocument();
    // router.refresh() after the reset: new booth objects, count back to 0.
    rerender(
      <RealtimeOrderBoard
        booths={[{ ...BOOTHS[0], daily_cup_cap: 200, cups_today: 0 }]}
        {...props}
      />,
    );
    expect(screen.getByText("0/200 items")).toBeInTheDocument();
  });

  it.each([
    [true, 1],
    [undefined, 0],
  ])(
    "numbersDegraded=%s shows the order-number warning %s time(s)",
    (numbersDegraded, count) => {
      render(
        <RealtimeOrderBoard
          booths={BOOTHS}
          initialOrders={[]}
          boardSettings={DEFAULT_BOARD_SETTINGS}
          numbersDegraded={numbersDegraded}
        />,
        { wrapper: TooltipProvider },
      );
      expect(
        screen.queryAllByText("Order numbers may be off. Refresh to retry."),
      ).toHaveLength(count);
      if (count > 0)
        expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
    },
  );

  it("refreshes the server data at most once per 5s, with a trailing call", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(PINNED_NOW);
    try {
      render(
        <RealtimeOrderBoard
          booths={BOOTHS}
          initialOrders={[]}
          boardSettings={DEFAULT_BOARD_SETTINGS}
        />,
        { wrapper: TooltipProvider },
      );
      for (const n of ["0001", "0002", "0003"]) {
        act(() =>
          realtime.emit?.({
            eventType: "INSERT",
            new: order({ id: n, order_number: n }),
            old: {},
          }),
        );
      }
      expect(router.refresh).toHaveBeenCalledTimes(1);
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(router.refresh).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not re-read for a booth with no cap", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    act(() => realtime.emit?.({ eventType: "INSERT", new: order(), old: {} }));
    expect(realtime.rpc).not.toHaveBeenCalled();
  });

  it("warns inside the last tenth of the cap, so staff can tell the queue", () => {
    render(
      <RealtimeOrderBoard
        booths={[{ ...BOOTHS[0], daily_cup_cap: 200, cups_today: 185 }]}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByRole("button", { name: /start a new service for/i }),
    ).toHaveClass("text-status-aging");
  });
});

describe("RealtimeOrderBoard booth active toggle", () => {
  it("shows a single booth's open/pause toggle inline, no modal needed", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByRole("button", {
        name: "Kopi Corner is open. Tap to pause.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /booth status/i }),
    ).not.toBeInTheDocument();
  });

  it("gates 2+ booths behind a 'Booths' dialog, reflecting each is_active state", async () => {
    const user = userEvent.setup();
    const booths = [
      { id: "b1", name: "Kopi Corner", is_active: true, open: true },
      { id: "b2", name: "Ice Cream Cart", is_active: false, open: false },
    ];
    render(
      <RealtimeOrderBoard
        booths={booths}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.queryByRole("button", { name: /Kopi Corner is/ }),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Booth status, 1 of 2 open" }),
    );

    expect(
      screen.getByRole("button", {
        name: "Kopi Corner is open. Tap to pause.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Ice Cream Cart is paused. Tap to resume.",
      }),
    ).toBeInTheDocument();
  });

  it("does not count an over-limit booth as open", () => {
    const booths = [
      { id: "b1", name: "Kopi Corner", is_active: true, open: true },
      {
        id: "b2",
        name: "Ice Cream Cart",
        is_active: true,
        open: true,
        over_limit: true,
      },
    ];
    render(
      <RealtimeOrderBoard
        booths={booths}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByRole("button", { name: "Booth status, 1 of 2 open" }),
    ).toBeInTheDocument();
  });

  it("stays reachable for a paused booth with no active orders", async () => {
    // visibleBooths (the filter dropdown's source) drops an inactive booth
    // with nothing in flight — the dialog's list must not, or there'd be no
    // way to turn it back on.
    const user = userEvent.setup();
    const booths = [
      { id: "b1", name: "Kopi Corner", is_active: true, open: true },
      { id: "b2", name: "Ice Cream Cart", is_active: false, open: false },
    ];
    render(
      <RealtimeOrderBoard
        booths={booths}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    await user.click(
      screen.getByRole("button", { name: "Booth status, 1 of 2 open" }),
    );
    expect(
      screen.getByRole("button", {
        name: "Ice Cream Cart is paused. Tap to resume.",
      }),
    ).toBeInTheDocument();
  });

  it("toggles instantly and calls toggleBoothActive", async () => {
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(
      screen.getByRole("button", {
        name: "Kopi Corner is open. Tap to pause.",
      }),
    );

    expect(
      screen.getByRole("button", {
        name: "Kopi Corner is paused. Tap to resume.",
      }),
    ).toBeInTheDocument();
    expect(toggleBoothActive).toHaveBeenCalledWith("b1", false);
  });

  it("reverts the toggle when it fails", async () => {
    vi.mocked(toggleBoothActive).mockResolvedValue({
      success: false,
      error: "Could not update booth",
    });
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(
      screen.getByRole("button", {
        name: "Kopi Corner is open. Tap to pause.",
      }),
    );

    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "Kopi Corner is open. Tap to pause.",
        }),
      ).toBeInTheDocument(),
    );
  });

  it("rolls back and reports a rejected booth-toggle request", async () => {
    vi.mocked(toggleBoothActive).mockRejectedValueOnce(new Error("offline"));
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    await user.click(
      screen.getByRole("button", {
        name: "Kopi Corner is open. Tap to pause.",
      }),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Could not update the booth. Refresh to check its status.",
      ),
    );
    expect(
      screen.getByRole("button", {
        name: "Kopi Corner is open. Tap to pause.",
      }),
    ).toBeInTheDocument();
  });

  it("keeps the filter dropdown and header toggle after pausing the booth you're filtered to, even with nothing in flight", async () => {
    // Regression: visibleBooths used to drop a paused-and-empty booth
    // unconditionally, including the one the vendor had the board filtered
    // to — which collapsed multiBooth to false on the same render and
    // yanked the Select + the header's own toggle out from under the tap
    // that had just paused it.
    const user = userEvent.setup();
    const booths = [
      { id: "b1", name: "Kopi Corner", is_active: true, open: true },
      { id: "b2", name: "Ice Cream Cart", is_active: true, open: true },
    ];
    render(
      <RealtimeOrderBoard
        booths={booths}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: /Ice Cream Cart/ }));

    await user.click(
      screen.getByRole("button", {
        name: "Ice Cream Cart is open. Tap to pause.",
      }),
    );

    expect(screen.getByRole("combobox")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Ice Cream Cart is paused. Tap to resume.",
      }),
    ).toBeInTheDocument();
  });
});

describe("RealtimeOrderBoard walk-up order button", () => {
  it("opens the walk-up dialog for the sole active booth", async () => {
    vi.mocked(getWalkupMenu).mockResolvedValue({
      menuItems: [],
      remaining: {},
      categories: [],
      expectsPayment: false,
      paymentKind: null,
    });
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(screen.getByRole("button", { name: /new order/i }));

    expect(screen.getByText("New walk-up order")).toBeInTheDocument();
    await waitFor(() => expect(getWalkupMenu).toHaveBeenCalledWith("b1"));
  });

  it("does not offer a paused booth as a walk-up target", async () => {
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={[
          { id: "b1", name: "Kopi Corner", is_active: false, open: false },
        ]}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(screen.getByRole("button", { name: /new order/i }));

    expect(
      screen.getByText(/no open booths to take a walk-up order for/i),
    ).toBeInTheDocument();
    // No active booth to preselect — getWalkupMenu never fires.
    expect(getWalkupMenu).not.toHaveBeenCalled();
  });
});

describe("RealtimeOrderBoard event-mode (walkup_default)", () => {
  it("auto-opens the walk-up dialog on load when the sole booth defaults to it", async () => {
    vi.mocked(getWalkupMenu).mockResolvedValue({
      menuItems: [],
      remaining: {},
      categories: [],
      expectsPayment: false,
      paymentKind: null,
    });
    render(
      <RealtimeOrderBoard
        booths={[
          {
            id: "b1",
            name: "Kopi Corner",
            is_active: true,
            open: true,
            walkup_default: true,
          },
        ]}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    expect(await screen.findByText("New walk-up order")).toBeInTheDocument();
    await waitFor(() => expect(getWalkupMenu).toHaveBeenCalledWith("b1"));
  });

  it("does not auto-open when only one of several booths is walk-up", () => {
    render(
      <RealtimeOrderBoard
        booths={[
          { id: "b1", name: "Kopi Corner", is_active: true, open: true },
          {
            id: "b2",
            name: "Event Stall",
            is_active: true,
            open: true,
            walkup_default: true,
          },
        ]}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    expect(screen.queryByText("New walk-up order")).not.toBeInTheDocument();
    expect(getWalkupMenu).not.toHaveBeenCalled();
  });

  it("opens on a walk-up booth when every active booth is walk-up", async () => {
    vi.mocked(getWalkupMenu).mockResolvedValue({
      menuItems: [],
      remaining: {},
      categories: [],
      expectsPayment: false,
      paymentKind: null,
    });
    render(
      <RealtimeOrderBoard
        booths={[
          {
            id: "b1",
            name: "Event Stall",
            is_active: true,
            open: true,
            walkup_default: true,
          },
          {
            id: "b2",
            name: "Event Cart",
            is_active: true,
            open: true,
            walkup_default: true,
          },
          { id: "b3", name: "Old QR", is_active: false, open: false },
        ]}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    expect(await screen.findByText("New walk-up order")).toBeInTheDocument();
    await waitFor(() => expect(getWalkupMenu).toHaveBeenCalledWith("b1"));
  });

  it.each([
    {
      name: "the day's rank when the booth already has a baseline",
      reset: true,
      baselines: {
        b1: { day: "0845", services: [] },
      } as Record<string, NumberingBaselines>,
      expected: "Order #003 added to the board",
    },
    {
      name: "#001 for the booth's first order of the day",
      reset: true,
      baselines: {} as Record<string, NumberingBaselines>,
      expected: "Order #001 added to the board",
    },
    {
      name: "the permanent number when daily reset is off",
      reset: false,
      baselines: {} as Record<string, NumberingBaselines>,
      expected: "Order #0847 added to the board",
    },
  ])(
    "names a walk-up order by $name",
    async ({ reset, baselines, expected }) => {
      vi.mocked(getWalkupMenu).mockResolvedValue({
        menuItems: [
          {
            id: "m1",
            name: "Kopi",
            description: "",
            available: true,
            price_cents: 350,
          },
        ],
        remaining: {},
        categories: [],
        expectsPayment: false,
        paymentKind: null,
      });
      vi.mocked(placeWalkupOrder).mockResolvedValue({
        success: true,
        orderNumber: "0847",
        accessToken: "tok",
        payment: null,
      });
      const user = userEvent.setup();
      render(
        <RealtimeOrderBoard
          booths={[
            {
              id: "b1",
              name: "Event Stall",
              is_active: true,
              open: true,
              walkup_default: true,
            },
          ]}
          initialOrders={[]}
          boardSettings={{
            ...DEFAULT_BOARD_SETTINGS,
            daily_order_number_reset: reset,
          }}
          dailyOrderNumberBaselines={baselines}
        />,
        { wrapper: TooltipProvider },
      );

      await user.click(await screen.findByRole("button", { name: "Kopi" }));
      await user.click(
        screen.getByRole("button", { name: /add order · 1 item/i }),
      );

      await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expected));
    },
  );

  it("does not auto-open for a walk-up booth that is switched off", () => {
    render(
      <RealtimeOrderBoard
        booths={[
          { id: "b1", name: "Kopi Corner", is_active: true, open: true },
          {
            id: "b2",
            name: "Last Weekend's Event",
            is_active: false,
            open: false,
            walkup_default: true,
          },
        ]}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.queryByText("New walk-up order")).not.toBeInTheDocument();
  });

  it("does not auto-open the walk-up dialog for an ordinary QR booth", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.queryByText("New walk-up order")).not.toBeInTheDocument();
    expect(getWalkupMenu).not.toHaveBeenCalled();
  });

  it("offers a 'Set up for an event' entry point alongside 'Add your first booth' when a vendor has no booths yet", () => {
    render(
      <RealtimeOrderBoard
        booths={[]}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByRole("link", { name: /add your first booth/i }),
    ).toHaveAttribute("href", "/dashboard/booths/new");
    expect(
      screen.getByRole("link", { name: /set up for an event/i }),
    ).toHaveAttribute("href", "/dashboard/booths/new?mode=event");
  });
});

describe("RealtimeOrderBoard batch mark-ready", () => {
  it("has no Select control when no order is preparing or ready", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[order({ id: "o1", status: "pending" })]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.queryByRole("button", { name: /select/i }),
    ).not.toBeInTheDocument();
  });

  it("lets a vendor select multiple preparing orders and mark them ready in one tap", async () => {
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ id: "o1", order_number: "0001", status: "preparing" }),
          order({ id: "o2", order_number: "0002", status: "preparing" }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(screen.getByRole("button", { name: /^select$/i }));
    await user.click(
      screen.getByRole("checkbox", { name: /select order #0001/i }),
    );
    await user.click(
      screen.getByRole("checkbox", { name: /select order #0002/i }),
    );

    const markReadyButton = screen.getByRole("button", {
      name: /mark 2 ready/i,
    });
    await user.click(markReadyButton);

    await waitFor(() => {
      expect(advanceOrder).toHaveBeenCalledWith("o1", "preparing");
      expect(advanceOrder).toHaveBeenCalledWith("o2", "preparing");
    });
    expect(advanceOrder).toHaveBeenCalledTimes(2);
  });

  it("splits a mixed Select all into a ready step and a pick-up step", async () => {
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ id: "o1", order_number: "0001", status: "preparing" }),
          order({ id: "o2", order_number: "0002", status: "preparing" }),
          order({ id: "o3", order_number: "0003", status: "ready" }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(screen.getAllByRole("button", { name: /^select$/i })[0]);
    await user.click(screen.getByRole("button", { name: "Select all" }));
    // Nothing happens until the vendor reads the counts and confirms one.
    expect(advanceOrder).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Complete 1" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Mark 2 ready" }));

    await waitFor(() => expect(advanceOrder).toHaveBeenCalledTimes(2));
    expect(advanceOrder).toHaveBeenCalledWith("o1", "preparing");
    expect(advanceOrder).toHaveBeenCalledWith("o2", "preparing");
    expect(advanceOrder).not.toHaveBeenCalledWith("o3", "preparing");
    expect(toast).toHaveBeenCalledWith(
      "Marked 2 orders ready",
      expect.anything(),
    );

    // The two just moved are unticked, so the ready button has nothing left
    // to act on; the order that was already ready is still ticked.
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: /mark \d+ ready/i }),
      ).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Complete 1" }));

    await waitFor(() => expect(advanceOrder).toHaveBeenCalledTimes(3));
    expect(advanceOrder).toHaveBeenLastCalledWith("o3", "ready");
    expect(toast).toHaveBeenCalledWith("Completed 1 order", expect.anything());
    // Nothing left ticked: select mode ends.
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: /^select$/i }),
      ).not.toHaveLength(0),
    );
  });

  it("marks every ready order picked up when nothing is still being made", async () => {
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ id: "o1", order_number: "0001", status: "ready" }),
          order({ id: "o2", order_number: "0002", status: "ready" }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(screen.getByRole("button", { name: /^select$/i }));
    // With nothing ticked the bar asks for a pick, not "Mark 0".
    expect(screen.getByRole("button", { name: "Pick orders" })).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: /mark \d+ ready/i }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Select all" }));
    await user.click(screen.getByRole("button", { name: "Complete 2" }));

    await waitFor(() => expect(advanceOrder).toHaveBeenCalledTimes(2));
    expect(advanceOrder).toHaveBeenCalledWith("o1", "ready");
    expect(advanceOrder).toHaveBeenCalledWith("o2", "ready");
    expect(toast).toHaveBeenCalledWith("Completed 2 orders", expect.anything());
  });

  it("undoes a whole batch from its toast", async () => {
    vi.mocked(revertOrderAdvance).mockResolvedValue({
      success: true,
      status: "ready",
    });
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ id: "o1", order_number: "0001", status: "ready" }),
          order({ id: "o2", order_number: "0002", status: "ready" }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    await user.click(screen.getByRole("button", { name: /^select$/i }));
    await user.click(screen.getByRole("button", { name: "Select all" }));
    await user.click(screen.getByRole("button", { name: "Complete 2" }));
    await waitFor(() => expect(advanceOrder).toHaveBeenCalledTimes(2));

    const batchToast = vi
      .mocked(toast)
      .mock.calls.find(([message]) => message === "Completed 2 orders");
    const options = batchToast?.[1] as {
      action: { label: string; onClick: () => Promise<void> };
    };
    expect(options.action.label).toBe("Undo");
    await options.action.onClick();

    expect(revertOrderAdvance).toHaveBeenCalledWith(
      "o1",
      "ready",
      "completed",
      "not_required",
    );
    expect(revertOrderAdvance).toHaveBeenCalledWith(
      "o2",
      "ready",
      "completed",
      "not_required",
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Put 2 orders back"),
    );
  });

  it("ticks a ticket when it is tapped anywhere, not only on its checkbox", async () => {
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({
            id: "o1",
            order_number: "0001",
            status: "ready",
            customer_name: "Mei Ling",
          }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    await user.click(screen.getByRole("button", { name: /^select$/i }));
    expect(screen.getByRole("button", { name: "Pick orders" })).toBeDisabled();

    await user.click(screen.getByText("Mei Ling"));
    expect(screen.getByRole("button", { name: "Complete 1" })).toBeEnabled();
    // Ticking a ticket moves nothing by itself.
    expect(advanceOrder).not.toHaveBeenCalled();
  });

  it("turns Select all into Clear all once everything is ticked", async () => {
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ id: "o1", order_number: "0001", status: "preparing" }),
          order({ id: "o2", order_number: "0002", status: "preparing" }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(screen.getByRole("button", { name: /^select$/i }));
    await user.click(screen.getByRole("button", { name: "Select all" }));
    await user.click(screen.getByRole("button", { name: "Clear all" }));

    expect(screen.getByRole("button", { name: "Pick orders" })).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: /mark \d+/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Select all" }),
    ).toBeInTheDocument();
  });

  it("reports both completed and rejected requests in a batch", async () => {
    vi.mocked(advanceOrder)
      .mockResolvedValueOnce({ success: true, status: "ready" })
      .mockRejectedValueOnce(new Error("offline"));
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ id: "o1", order_number: "0001" }),
          order({ id: "o2", order_number: "0002" }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    await user.click(screen.getByRole("button", { name: /^select$/i }));
    await user.click(screen.getByRole("button", { name: "Select all" }));
    await user.click(screen.getByRole("button", { name: /mark 2 ready/i }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "1 order couldn't be updated",
        expect.objectContaining({
          action: expect.objectContaining({ label: "Retry" }),
        }),
      ),
    );
    expect(toast).toHaveBeenCalledWith(
      "Marked 1 order ready",
      expect.anything(),
    );
    expect(advanceOrder).toHaveBeenCalledWith("o1", "preparing");
    expect(advanceOrder).toHaveBeenCalledWith("o2", "preparing");
    expect(advanceOrder).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: /^select$/i })).toBeEnabled();
  });

  it("retries only the dropped order from the batch toast", async () => {
    vi.mocked(advanceOrder)
      .mockResolvedValueOnce({ success: true, status: "ready" })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ success: true, status: "ready" });
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ id: "o1", order_number: "0001" }),
          order({ id: "o2", order_number: "0002" }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    await user.click(screen.getByRole("button", { name: /^select$/i }));
    await user.click(screen.getByRole("button", { name: "Select all" }));
    await user.click(screen.getByRole("button", { name: /mark 2 ready/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    const options = vi.mocked(toast.error).mock.calls[0][1] as unknown as {
      action: { onClick: () => void };
    };
    await act(async () => options.action.onClick());
    await waitFor(() => expect(advanceOrder).toHaveBeenCalledTimes(3));
    expect(vi.mocked(advanceOrder).mock.calls[2]).toEqual(["o2", "preparing"]);
  });

  it.each(["stale", "rejected"])(
    "guards bulk pickup and reports a %s order alongside successful pickups",
    async (failure) => {
      vi.mocked(advanceOrder).mockResolvedValueOnce({
        success: true,
        status: "completed",
      });
      if (failure === "stale")
        vi.mocked(advanceOrder).mockResolvedValueOnce({
          success: false,
          error: "Order changed. Please refresh.",
        });
      else vi.mocked(advanceOrder).mockRejectedValueOnce(new Error("offline"));
      const user = userEvent.setup();
      render(
        <RealtimeOrderBoard
          booths={BOOTHS}
          initialOrders={[
            order({ id: "o1", order_number: "0001", status: "ready" }),
            order({ id: "o2", order_number: "0002", status: "ready" }),
          ]}
          boardSettings={DEFAULT_BOARD_SETTINGS}
        />,
        { wrapper: TooltipProvider },
      );
      await user.click(screen.getByRole("button", { name: /^select$/i }));
      await user.click(screen.getByRole("button", { name: "Select all" }));
      await user.click(screen.getByRole("button", { name: "Complete 2" }));
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          "1 order couldn't be updated",
          ...(failure === "rejected"
            ? [
                expect.objectContaining({
                  action: expect.objectContaining({ label: "Retry" }),
                }),
              ]
            : []),
        ),
      );
      expect(toast).toHaveBeenCalledWith(
        "Completed 1 order",
        expect.anything(),
      );
      expect(toast).not.toHaveBeenCalledWith(
        "Completed 2 orders",
        expect.anything(),
      );
      expect(vi.mocked(advanceOrder).mock.calls).toEqual([
        ["o1", "ready"],
        ["o2", "ready"],
      ]);
      expect(screen.getByRole("button", { name: /^select$/i })).toBeEnabled();
    },
  );

  it("floats the selection bar over the board instead of pushing it down", async () => {
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ id: "o1", order_number: "0001", status: "ready" }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    await user.click(screen.getByRole("button", { name: /^select$/i }));

    const bar = screen.getByRole("toolbar", { name: "Selected orders" });
    expect(bar).toHaveClass("fixed", "bottom-0");
    expect(bar.className).toMatch(/safe-area-inset-bottom/);
    expect(
      within(bar).getByRole("button", { name: "Cancel" }),
    ).toBeInTheDocument();
    expect(
      within(bar).getByRole("button", { name: "Select all" }),
    ).toBeInTheDocument();
    // Select mode is on, so its own button is gone from the header.
    expect(
      screen.queryByRole("button", { name: /^select$/i }),
    ).not.toBeInTheDocument();

    await user.click(within(bar).getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByRole("toolbar", { name: "Selected orders" }),
    ).not.toBeInTheDocument();
  });
});

function renderBoard(orders: BoardOrder[], showReadyColumn = false) {
  render(
    <RealtimeOrderBoard
      booths={BOOTHS}
      initialOrders={orders}
      boardSettings={{
        ...DEFAULT_BOARD_SETTINGS,
        show_ready_column: showReadyColumn,
      }}
    />,
    { wrapper: TooltipProvider },
  );
}

describe("RealtimeOrderBoard Preparing header", () => {
  const preparingHeader = () =>
    screen.getByRole("heading", { name: /^Preparing \(\d+\)$/ })
      .parentElement as HTMLElement;

  it("puts Select in the Preparing header", () => {
    renderBoard([
      order({ id: "o1", order_number: "0001", status: "pending" }),
      order({ id: "o2", order_number: "0002", status: "preparing" }),
    ]);
    expect(
      within(preparingHeader()).getByRole("button", { name: /^select$/i }),
    ).toBeInTheDocument();
    expect(
      within(preparingHeader()).getByRole("button", { name: "About Select" }),
    ).toBeInTheDocument();
  });

  it("marks every preparing order ready in one tap and can undo it", async () => {
    vi.mocked(revertOrderAdvance).mockResolvedValue({
      success: true,
      status: "preparing",
    });
    const user = userEvent.setup();
    renderBoard([
      order({ id: "o1", order_number: "0001", status: "preparing" }),
      order({ id: "o2", order_number: "0002", status: "preparing" }),
      order({ id: "o3", order_number: "0003", status: "ready" }),
    ]);

    await user.click(
      within(preparingHeader()).getByRole("button", {
        name: "Mark all 2 ready",
      }),
    );

    await waitFor(() => expect(advanceOrder).toHaveBeenCalledTimes(2));
    expect(advanceOrder).toHaveBeenCalledWith("o1", "preparing");
    expect(advanceOrder).toHaveBeenCalledWith("o2", "preparing");
    const batchToast = vi
      .mocked(toast)
      .mock.calls.find(([message]) => message === "Marked 2 orders ready");
    const options = batchToast?.[1] as {
      action: { label: string; onClick: () => Promise<void> };
    };
    expect(options.action.label).toBe("Undo");
    await options.action.onClick();
    expect(revertOrderAdvance).toHaveBeenCalledWith(
      "o1",
      "preparing",
      "ready",
      "not_required",
    );
  });

  it("is not offered for a single preparing order, which has its own button", () => {
    renderBoard([
      order({ id: "o1", order_number: "0001", status: "preparing" }),
      order({ id: "o2", order_number: "0002", status: "ready" }),
    ]);
    expect(
      screen.queryByRole("button", { name: /^mark all/i }),
    ).not.toBeInTheDocument();
  });

  it("never offers a bulk pick-up outside Select: customers collect one at a time", () => {
    renderBoard([
      order({ id: "o1", order_number: "0001", status: "ready" }),
      order({ id: "o2", order_number: "0002", status: "ready" }),
    ]);
    expect(
      screen.queryByRole("button", { name: /^complete \d+$/i }),
    ).not.toBeInTheDocument();
  });

  it("steps aside while Select is on", async () => {
    const user = userEvent.setup();
    renderBoard([
      order({ id: "o1", order_number: "0001", status: "preparing" }),
      order({ id: "o2", order_number: "0002", status: "preparing" }),
    ]);
    await user.click(screen.getByRole("button", { name: /^select$/i }));
    expect(
      screen.queryByRole("button", { name: "Mark all 2 ready" }),
    ).not.toBeInTheDocument();
  });
});

describe("RealtimeOrderBoard Ready column on", () => {
  it("puts pending, preparing and ready orders in their own columns", () => {
    renderBoard(
      [
        order({ id: "o1", order_number: "0001", status: "pending" }),
        order({ id: "o2", order_number: "0002", status: "confirmed" }),
        order({ id: "o3", order_number: "0003", status: "preparing" }),
        order({ id: "o4", order_number: "0004", status: "ready" }),
      ],
      true,
    );
    expect(
      screen.getByRole("heading", { name: "Incoming (2)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Preparing (1)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Ready (1)" }),
    ).toBeInTheDocument();
  });

  it("keeps every column, with an empty state, when only one has orders", () => {
    renderBoard([order({ id: "o1", status: "preparing" })], true);
    expect(
      screen.getByRole("heading", { name: "Incoming (0)" }),
    ).toBeInTheDocument();
    expect(screen.getByText("No new orders")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Ready (0)" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Nothing waiting for pickup")).toBeInTheDocument();
  });

  it("offers Select in the Ready header and no bulk mark-ready there", () => {
    renderBoard(
      [
        order({ id: "o1", order_number: "0001", status: "ready" }),
        order({ id: "o2", order_number: "0002", status: "ready" }),
      ],
      true,
    );
    const header = screen.getByRole("heading", { name: "Ready (2)" })
      .parentElement as HTMLElement;
    expect(
      within(header).getByRole("button", { name: /^select$/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^mark all/i }),
    ).not.toBeInTheDocument();
  });

  it("keeps the phone switcher at three tabs", () => {
    renderBoard([order({ id: "o1", status: "ready" })], true);
    const group = screen.getByRole("radiogroup", {
      name: "Which orders to show",
    });
    expect(within(group).getAllByRole("radio")).toHaveLength(3);
  });
});

describe("RealtimeOrderBoard Ready column off (default)", () => {
  it("shows two columns with ready orders last in Preparing", () => {
    renderBoard([
      order({ id: "o1", order_number: "0001", status: "pending" }),
      order({ id: "o3", order_number: "0003", status: "ready" }),
      order({ id: "o4", order_number: "0004", status: "preparing" }),
    ]);
    expect(
      screen.getByRole("heading", { name: "Incoming (1)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Preparing (2)" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /^Ready \(/ }),
    ).not.toBeInTheDocument();
    const column = screen
      .getByRole("heading", { name: "Preparing (2)" })
      .closest("section") as HTMLElement;
    const picked = within(column).getByRole("button", {
      name: "Complete",
    });
    const making = within(column).getByRole("button", { name: "Mark ready" });
    expect(
      making.compareDocumentPosition(picked) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("offers two phone tabs, with ready orders counted under Preparing", () => {
    renderBoard([order({ id: "o1", status: "ready" })]);
    const group = screen.getByRole("radiogroup", {
      name: "Which orders to show",
    });
    expect(within(group).getAllByRole("radio")).toHaveLength(2);
    expect(
      within(group).getByRole("radio", { name: "Preparing (1)" }),
    ).toBeInTheDocument();
  });

  it("selects across Preparing and ready orders from the Preparing header", () => {
    renderBoard([order({ id: "o1", order_number: "0001", status: "ready" })]);
    const header = screen.getByRole("heading", { name: "Preparing (1)" })
      .parentElement as HTMLElement;
    expect(
      within(header).getByRole("button", { name: /^select$/i }),
    ).toBeInTheDocument();
  });
});

describe("RealtimeOrderBoard start all incoming", () => {
  function renderIncoming(
    orders: BoardOrder[],
    booths: Parameters<typeof RealtimeOrderBoard>[0]["booths"] = BOOTHS,
  ) {
    render(
      <RealtimeOrderBoard
        booths={booths}
        initialOrders={orders}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
  }

  it("starts every incoming order in one tap and can undo it", async () => {
    vi.mocked(advanceOrder).mockResolvedValue({
      success: true,
      status: "preparing",
    });
    vi.mocked(revertOrderAdvance).mockResolvedValue({
      success: true,
      status: "pending",
    });
    const user = userEvent.setup();
    renderIncoming([
      order({ id: "o1", order_number: "0001", status: "pending" }),
      order({ id: "o2", order_number: "0002", status: "pending" }),
      order({ id: "o3", order_number: "0003", status: "preparing" }),
    ]);

    await user.click(screen.getByRole("button", { name: "Start all 2" }));

    await waitFor(() => expect(advanceOrder).toHaveBeenCalledTimes(2));
    expect(advanceOrder).toHaveBeenCalledWith("o1", "pending");
    expect(advanceOrder).toHaveBeenCalledWith("o2", "pending");

    const startedToast = vi
      .mocked(toast)
      .mock.calls.find(([message]) => message === "Started 2 orders");
    const options = startedToast?.[1] as {
      action: { label: string; onClick: () => Promise<void> };
    };
    expect(options.action.label).toBe("Undo");
    await options.action.onClick();
    expect(revertOrderAdvance).toHaveBeenCalledWith(
      "o1",
      "pending",
      "preparing",
      "not_required",
    );
    expect(revertOrderAdvance).toHaveBeenCalledWith(
      "o2",
      "pending",
      "preparing",
      "not_required",
    );
  });

  it("leaves out an order whose payment still needs checking", async () => {
    const user = userEvent.setup();
    renderIncoming([
      order({ id: "o1", order_number: "0001", status: "pending" }),
      order({ id: "o2", order_number: "0002", status: "pending" }),
      order({
        id: "o3",
        order_number: "0003",
        status: "pending",
        payment_status: "claimed",
      }),
    ]);

    await user.click(screen.getByRole("button", { name: "Start all 2" }));

    await waitFor(() => expect(advanceOrder).toHaveBeenCalledTimes(2));
    expect(advanceOrder).not.toHaveBeenCalledWith("o3", "pending");
  });

  it("is not offered for a single incoming order", () => {
    renderIncoming([
      order({ id: "o1", order_number: "0001", status: "pending" }),
    ]);
    expect(
      screen.queryByRole("button", { name: /^start all/i }),
    ).not.toBeInTheDocument();
  });

  it("is not offered at a booth that waits for the customer to arrive", () => {
    renderIncoming(
      [
        order({ id: "o1", order_number: "0001", status: "pending" }),
        order({ id: "o2", order_number: "0002", status: "pending" }),
      ],
      [{ ...BOOTHS[0]!, requires_arrival_confirm: true }],
    );
    expect(
      screen.queryByRole("button", { name: /^start all/i }),
    ).not.toBeInTheDocument();
  });
});

describe("RealtimeOrderBoard arrival-hold label", () => {
  it("says the customer is not here yet and offers no Start until they check in", () => {
    render(
      <RealtimeOrderBoard
        booths={[
          { ...BOOTHS[0]!, requires_arrival_confirm: true },
          { id: "b2", name: "Tea Stand", is_active: true, open: true },
        ]}
        initialOrders={[
          order({ id: "o1", order_number: "0001", status: "pending" }),
          order({
            id: "o2",
            booth_id: "b2",
            order_number: "0002",
            status: "pending",
          }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getAllByText("Not here yet")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Start" })).toHaveLength(1);
  });
});

describe("RealtimeOrderBoard own walk-up alert", () => {
  const WALKUP_BOOTH = {
    id: "b1",
    name: "Event Stall",
    is_active: true,
    open: true,
    walkup_default: true,
  };

  function insert(o: BoardOrder) {
    act(() => realtime.emit?.({ eventType: "INSERT", new: o, old: {} }));
  }

  beforeEach(() => {
    vi.mocked(getWalkupMenu).mockResolvedValue({
      menuItems: [
        {
          id: "m1",
          name: "Kopi",
          description: "",
          available: true,
          price_cents: 350,
        },
      ],
      remaining: {},
      categories: [],
      expectsPayment: false,
      paymentKind: null,
    });
  });

  async function placeWalkup(before?: () => void) {
    let finish!: () => void;
    vi.mocked(placeWalkupOrder).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () =>
            resolve({
              success: true,
              orderNumber: "0003",
              accessToken: "tok",
              payment: null,
            });
        }),
    );
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={[WALKUP_BOOTH]}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    await user.click(
      screen.getByRole("button", { name: /add order · 1 item/i }),
    );
    before?.();
    await act(async () => finish());
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        expect.stringMatching(/^Order #0*[13] added to the board$/),
      ),
    );
  }

  const OWN = order({
    id: "w3",
    order_number: "0003",
    status: "preparing",
    source: "walkup",
    created_at: PINNED_NOW.toISOString(),
  });

  it("does not alert for its own walk-up arriving after the dialog returns", async () => {
    await placeWalkup();
    insert(OWN);
    expect(playSound).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalledWith(expect.stringMatching(/^New order/));
  });

  it("does not alert for its own walk-up arriving before the dialog returns", async () => {
    await placeWalkup(() => insert(OWN));
    expect(playSound).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalledWith(expect.stringMatching(/^New order/));
  });

  it("still alerts for a walk-up placed elsewhere while its own is in flight", async () => {
    await placeWalkup(() => insert({ ...OWN, id: "w4", order_number: "0004" }));
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      expect.stringMatching(/^New order #\d+ · Priya$/),
    );
  });

  it("alerts for a walk-up another device placed", async () => {
    render(
      <RealtimeOrderBoard
        booths={[{ ...WALKUP_BOOTH, walkup_default: false }]}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    insert(OWN);
    expect(playSound).toHaveBeenCalledTimes(1);
  });
});

describe("RealtimeOrderBoard payment filter", () => {
  it("hides a pending-payment QR order from the board", () => {
    const orders = [
      order({
        id: "1",
        order_number: "0001",
        status: "pending",
        payment_status: "pending",
        source: "qr",
      }),
      order({
        id: "2",
        order_number: "0002",
        status: "pending",
        payment_status: "not_required",
        source: "qr",
      }),
    ];
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={orders}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.queryByText(byOrderNumber(/#0001/), ORDER_NUMBER_OPTS),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(byOrderNumber(/#0002/), ORDER_NUMBER_OPTS),
    ).toBeInTheDocument();
  });

  it("still shows a pending-payment walk-up order", () => {
    const orders = [
      order({
        id: "1",
        order_number: "0001",
        status: "pending",
        payment_status: "pending",
        source: "walkup",
      }),
    ];
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={orders}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByText(byOrderNumber(/#0001/), ORDER_NUMBER_OPTS),
    ).toBeInTheDocument();
  });
});

describe("RealtimeOrderBoard booth colours", () => {
  // "a" and "i" landed on the same hue under the old id hash.
  const TWO_BOOTHS = [
    { id: "a", name: "Kopi Corner", is_active: true, open: true },
    { id: "i", name: "Teh Stand", is_active: true, open: true },
  ];

  it("gives each booth's tickets a different dot, labelled with the booth", () => {
    render(
      <RealtimeOrderBoard
        booths={TWO_BOOTHS}
        initialOrders={[
          order({ id: "o1", order_number: "0001", booth_id: "a" }),
          order({ id: "o2", order_number: "0002", booth_id: "i" }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    const kopi = screen.getByTitle(
      "Kopi Corner's colour, the same on its tickets and in the booth filter",
    );
    const teh = screen.getByTitle(
      "Teh Stand's colour, the same on its tickets and in the booth filter",
    );
    expect(kopi.style.backgroundColor).not.toBe("");
    expect(kopi.style.backgroundColor).not.toBe(teh.style.backgroundColor);
  });
});

describe("RealtimeOrderBoard numbering across restarts and midnight", () => {
  const RESET_ON = {
    ...DEFAULT_BOARD_SETTINGS,
    daily_order_number_reset: true,
  };
  const shown = () =>
    screen
      .getAllByText(byOrderNumber(/^#\d+$/), ORDER_NUMBER_OPTS)
      .map((el) => el.textContent)
      .sort();
  const at = (minutesAgo: number) =>
    new Date(Date.now() - minutesAgo * 60_000).toISOString();

  it("keeps each earlier order's number across two restarts", () => {
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          order({ id: "a", order_number: "0010", created_at: at(30) }),
          order({ id: "b", order_number: "0011", created_at: at(20) }),
          order({ id: "c", order_number: "0012", created_at: at(5) }),
          order({ id: "d", order_number: "0013", created_at: at(1) }),
        ]}
        boardSettings={RESET_ON}
        serviceStarts={{ b1: [at(25), at(3)] }}
      />,
      { wrapper: TooltipProvider },
    );
    expect(shown()).toEqual(["#001", "#001", "#001", "#002"]);
  });

  it("ranks an order from the new service as soon as Start new service succeeds, before the refresh", async () => {
    const user = userEvent.setup();
    vi.mocked(startNewService).mockResolvedValue({
      success: true,
      startedAt: at(1),
    });
    render(
      <RealtimeOrderBoard
        booths={[{ ...BOOTHS[0], daily_cup_cap: 100, cups_today: 3 }]}
        initialOrders={[
          order({ id: "a", order_number: "0010", created_at: at(10) }),
          order({ id: "b", order_number: "0011", created_at: at(0) }),
        ]}
        boardSettings={RESET_ON}
      />,
      { wrapper: TooltipProvider },
    );
    expect(shown()).toEqual(["#001", "#002"]);
    await user.click(
      screen.getByRole("button", { name: /Start a new service for Kopi/ }),
    );
    await user.click(screen.getByRole("button", { name: "Start new service" }));
    await waitFor(() => expect(shown()).toEqual(["#001", "#001"]));
    expect(router.refresh).toHaveBeenCalled();
  });

  it("rolls over at SGT midnight without a reload", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      vi.setSystemTime(new Date("2026-10-11T15:59:00Z"));
      render(
        <RealtimeOrderBoard
          booths={BOOTHS}
          initialOrders={[
            order({
              id: "a",
              order_number: "0010",
              created_at: "2026-10-11T15:58:00Z",
            }),
            order({
              id: "b",
              order_number: "0011",
              created_at: "2026-10-11T15:58:30Z",
            }),
          ]}
          boardSettings={RESET_ON}
        />,
        { wrapper: TooltipProvider },
      );
      expect(shown()).toEqual(["#001", "#002"]);
      act(() => {
        vi.advanceTimersByTime(2 * 60_000);
      });
      expect(shown()).toEqual(["#0010", "#0011"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("RealtimeOrderBoard booth dialog default on the All tab", () => {
  const TWO = [
    { id: "b1", name: "Kopi Cart", is_active: true, open: true },
    { id: "b2", name: "Teh Stand", is_active: true, open: true },
  ];

  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(getWalkupMenu).mockResolvedValue({
      menuItems: [],
      remaining: {},
      categories: [],
      expectsPayment: false,
      paymentKind: null,
    });
  });

  it("opens the walk-up dialog on the booth last used on this device", async () => {
    window.localStorage.setItem("qkit:last-board-booth", "b2");
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={TWO}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(screen.getByRole("button", { name: /new order/i }));

    await waitFor(() => expect(getWalkupMenu).toHaveBeenCalledWith("b2"));
  });

  it("opens the customer screen on the booth last used on this device", async () => {
    window.localStorage.setItem("qkit:last-board-booth", "b2");
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={TWO}
        initialOrders={[]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(screen.getByRole("button", { name: "Customer screen" }));

    expect(
      await screen.findByRole("radio", { name: "Teh Stand" }),
    ).toBeChecked();
  });
});

describe("RealtimeOrderBoard arrival timing", () => {
  it("times a card from arrival as soon as the check-in update arrives", () => {
    const minutesAgo = (minutes: number) =>
      new Date(PINNED_NOW.getTime() - minutes * 60_000).toISOString();
    const waiting = order({ status: "pending", created_at: minutesAgo(40) });
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[waiting]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    act(() =>
      realtime.emit?.({
        eventType: "UPDATE",
        new: { ...waiting, status: "preparing", arrived_at: minutesAgo(2) },
        old: {},
      }),
    );
    expect(
      screen.getByLabelText(/^2 minutes since arrival/),
    ).toBeInTheDocument();
  });
});

describe("RealtimeOrderBoard Check payment pop-up", () => {
  // Taps are ignored for a moment after the buttons change.
  let skipped = 0;
  const later = () => {
    skipped += 1000;
  };
  beforeEach(() => {
    const realNow = performance.now.bind(performance);
    vi.spyOn(performance, "now").mockImplementation(() => realNow() + skipped);
    vi.mocked(decidePayment).mockResolvedValue({
      success: false,
      error: "Could not reach PayKit. Try again.",
    });
  });

  const claimed = order({
    id: "o1",
    order_number: "0001",
    status: "pending",
    payment_status: "claimed",
  });

  async function openWithError() {
    const user = userEvent.setup();
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[claimed]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    await user.click(screen.getByRole("button", { name: "Check payment" }));
    await user.click(
      await screen.findByRole("button", { name: "Yes, start order" }),
    );
    await screen.findByText("Could not reach PayKit. Try again.");
    return user;
  }

  async function push(changes: Partial<BoardOrder>) {
    await act(async () =>
      realtime.emit?.({
        eventType: "UPDATE",
        new: { ...claimed, ...changes, updated_at: "2026-10-11T04:05:00Z" },
        old: {},
      }),
    );
  }

  const popup = () => screen.queryByRole("dialog");
  const board = () => screen.getByRole("region", { name: "Order board" });

  it("stays open, with its message, while the order moves column and leaves", async () => {
    await openWithError();
    await push({ status: "preparing" });
    expect(popup()).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Yes, accept payment" }),
    ).toBeInTheDocument();
    await push({ status: "cancelled" });
    expect(popup()).toBeInTheDocument();
    expect(
      screen.getByText("Could not reach PayKit. Try again."),
    ).toBeInTheDocument();
  });

  it("returns focus to the button that opened it, even after a column move", async () => {
    const user = await openWithError();
    await push({ status: "preparing" });
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Check payment" }),
      ).toHaveFocus(),
    );
  });

  it("focuses the board after accepting, and opens the next order clean", async () => {
    const user = userEvent.setup();
    vi.mocked(decidePayment)
      .mockResolvedValueOnce({ success: false, error: "Try later." })
      .mockResolvedValueOnce({ success: true, started: false });
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          claimed,
          order({ ...claimed, id: "o2", order_number: "0002" }),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    const buttons = () =>
      screen.getAllByRole("button", { name: "Check payment" });
    await user.click(buttons()[0]);
    const accept = () =>
      screen.findByRole("button", { name: "Yes, start order" });
    await user.click(await accept());
    await screen.findByText("Try later.");
    await user.click(await accept());
    await screen.findByRole("button", { name: "Back to board" });
    later();
    await user.click(screen.getByRole("button", { name: "Back to board" }));
    await waitFor(() => expect(board()).toHaveFocus());

    await user.click(buttons()[1]);
    await accept();
    expect(screen.queryByText("Try later.")).toBeNull();
  });

  it("walks through the waiting payments, longest waiting first", async () => {
    const user = userEvent.setup();
    vi.mocked(decidePayment).mockResolvedValue({
      success: true,
      started: true,
    });
    const waiting = (id: string, number: string, minute: string) =>
      order({
        ...claimed,
        id,
        order_number: number,
        customer_name: `Customer ${number}`,
        created_at: `2026-10-11T03:${minute}:00Z`,
      });
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[
          waiting("o1", "0001", "30"),
          waiting("o3", "0003", "20"),
          waiting("o2", "0002", "10"),
        ]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    const opener = document.querySelector('[data-check-payment="o1"]');
    await user.click(opener as HTMLElement);
    const accept = async () => {
      later();
      await user.click(
        await screen.findByRole("button", { name: "Yes, start order" }),
      );
    };
    await accept();
    later();
    await user.click(
      await screen.findByRole("button", {
        name: "Check next payment (2 left)",
      }),
    );
    // The same tap again must not decide the payment that just opened.
    const yes = await screen.findByRole("button", { name: "Yes, start order" });
    expect(screen.getByRole("dialog")).toHaveTextContent("Customer 0002");
    await user.click(yes);
    expect(decidePayment).toHaveBeenCalledTimes(1);

    await accept();
    later();
    await user.click(
      await screen.findByRole("button", {
        name: "Check next payment (1 left)",
      }),
    );
    await screen.findByRole("button", { name: "Yes, start order" });
    expect(screen.getByRole("dialog")).toHaveTextContent("Customer 0003");
    // Nothing left after this one, so it closes by itself.
    await accept();
    await waitFor(() => expect(popup()).toBeNull());
    await waitFor(() => expect(board()).toHaveFocus());
  });

  it("offers only Back to board when the waiting list empties", async () => {
    const user = userEvent.setup();
    vi.mocked(decidePayment).mockResolvedValue({
      success: true,
      started: true,
    });
    const other = order({ ...claimed, id: "o2", order_number: "0002" });
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[claimed, other]}
        boardSettings={DEFAULT_BOARD_SETTINGS}
      />,
      { wrapper: TooltipProvider },
    );
    const opener = document.querySelector('[data-check-payment="o1"]');
    await user.click(opener as HTMLElement);
    await user.click(
      await screen.findByRole("button", { name: "Yes, start order" }),
    );
    await screen.findByRole("button", { name: "Check next payment (1 left)" });
    await act(async () =>
      realtime.emit?.({
        eventType: "UPDATE",
        new: {
          ...other,
          status: "cancelled",
          updated_at: "2026-10-11T04:05:00Z",
        },
        old: {},
      }),
    );
    expect(screen.queryByRole("button", { name: /Check next/ })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Back to board" }),
    ).toBeInTheDocument();
  });

  it("puts focus on the board when that button is gone", async () => {
    const user = await openWithError();
    await push({ status: "cancelled" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(board()).toHaveFocus());
  });
});
