// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook, screen } from "@testing-library/react";
import { TooltipProvider } from "@merqo/ui/primitives";
import { toast } from "sonner";
import { renderWithAlerts as render } from "./alerts.fixtures";
import { useBatchSelection } from "./board-batch";
import { RealtimeOrderBoard } from "./realtime-order-board";
import { advanceOrder, revertOrderAdvance } from "./order-advance-actions";
import { DEFAULT_BOARD_SETTINGS, type BoardOrder } from "@/lib/types";

// What the database would answer a read with. The channel is healthy and, unless
// a test emits one, never delivers an event.
const db = vi.hoisted(() => ({
  rows: [] as unknown[],
  emit: (() => {}) as (payload: unknown) => void,
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: async () => ({ data: 0, error: null }),
    from: () => {
      let afterId: string | null = null;
      const query = {
        select: () => query,
        in: () => query,
        not: () => query,
        order: () => query,
        gt: (_column: string, id: string) => {
          afterId = id;
          return query;
        },
        limit: async () => ({
          data: afterId === null ? db.rows : [],
          error: null,
        }),
      };
      return query;
    },
    channel: () => {
      const channel = {
        on: (_event: string, _filter: unknown, cb: (p: unknown) => void) => {
          db.emit = cb;
          return channel;
        },
        subscribe: (cb?: (status: string) => void) => {
          cb?.("SUBSCRIBED");
          return channel;
        },
      };
      return channel;
    },
    removeChannel: () => {},
  }),
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: vi.fn(),
    success: vi.fn(),
    dismiss: vi.fn(),
  }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("./booths/actions", () => ({
  toggleBoothActive: vi.fn(),
  startNewService: vi.fn(),
}));
vi.mock("./walkup-menu-actions", () => ({ getWalkupMenu: vi.fn() }));
vi.mock("./walkup-actions", () => ({ placeWalkupOrder: vi.fn() }));
vi.mock("./order-sweep-actions", () => ({
  sweepReadyOrders: vi.fn(),
  sweepAbandonedPayments: vi.fn(),
  sweepExpiredPendingOrders: vi.fn(),
  reconcilePayments: vi.fn(),
}));
vi.mock("./order-advance-actions", () => ({
  advanceOrder: vi.fn(),
  revertOrderAdvance: vi.fn(),
}));
vi.mock("./alert-number-actions", () => ({
  resolveAlertNumbers: vi.fn(async () => ({})),
}));

// A whole row: a partial one would not parse as a live update.
const READY: BoardOrder = {
  id: "o1",
  booth_id: "b1",
  order_number: "0001",
  customer_name: "Priya",
  items: [{ menuItemId: "m1", name: "Flat White", quantity: 1 }],
  status: "ready",
  total_cents: 550,
  discount_cents: 0,
  payment_status: "claimed",
  discount_code: null,
  discount_label: null,
  payment_method_kind: null,
  paid_at: null,
  print_status: "not_required",
  print_status_updated_at: null,
  ready_at: null,
  completed_at: null,
  idempotency_key: null,
  priority_bumped_at: null,
  arrived_at: null,
  is_test: false,
  auto_completed: false,
  source: "walkup",
  created_at: "2026-06-12T04:00:00Z",
  updated_at: "2026-06-12T04:00:00Z",
};

const card = () => screen.queryByText("Priya");
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const tap = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

async function openBoard(order: BoardOrder = READY) {
  db.rows = [order];
  render(
    <RealtimeOrderBoard
      booths={[{ id: "b1", name: "Kopi Corner", is_active: true, open: true }]}
      initialOrders={[order]}
      boardSettings={DEFAULT_BOARD_SETTINGS}
    />,
    { wrapper: TooltipProvider },
  );
  await tick(0);
}

async function pressUndo() {
  const call = vi
    .mocked(toast)
    .mock.calls.find(([message]) => message === "Completed 1 order");
  const { action } = call?.[1] as unknown as {
    action: { onClick: () => Promise<void> };
  };
  await act(() => action.onClick());
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(advanceOrder).mockResolvedValue({
    success: true,
    status: "completed",
  });
  vi.mocked(revertOrderAdvance).mockResolvedValue({
    success: true,
    status: "ready",
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a ticket completed on the board", () => {
  it("leaves as soon as the live update arrives, and Undo brings it back", async () => {
    const paid = { ...READY, payment_status: "confirmed" } as BoardOrder;
    await openBoard(paid);
    await tap("Complete");

    db.rows = [];
    await act(async () =>
      db.emit({
        eventType: "UPDATE",
        new: {
          ...paid,
          status: "completed",
          updated_at: "2026-06-12T04:01:00Z",
        },
        old: {},
      }),
    );
    expect(card()).not.toBeInTheDocument();

    db.rows = [{ ...paid, updated_at: "2026-06-12T04:02:00Z" }];
    await pressUndo();
    expect(revertOrderAdvance).toHaveBeenCalledWith(
      "o1",
      "ready",
      "completed",
      "confirmed",
    );
    // The undo's own event is lost too: the owed read brings the ticket back.
    await tick(15_000);
    expect(
      screen.getByRole("button", { name: "Complete" }),
    ).toBeInTheDocument();
  });

  it("offers Complete again after an Undo when no live update ever arrives", async () => {
    await openBoard({ ...READY, payment_status: "confirmed" } as BoardOrder);
    await tap("Complete");
    const complete = () => screen.queryByRole("button", { name: "Complete" });
    expect(complete()).not.toBeInTheDocument();

    await pressUndo();
    expect(complete()).toBeInTheDocument();

    // The owed read returns the row the card already holds.
    await tick(15_000);
    expect(complete()).toBeInTheDocument();
  });

  it("leaves without a reload when the live update is lost", async () => {
    const walkup = { ...READY, payment_status: "not_required" } as BoardOrder;
    await openBoard(walkup);
    await tap("Complete");

    db.rows = [];
    await tick(15_000);

    expect(card()).not.toBeInTheDocument();
  });

  it("leaves after a batch Complete whose update is lost", async () => {
    await openBoard({ ...READY, payment_status: "not_required" } as BoardOrder);
    await tap("Select");
    await tap("Select all");
    await tap("Complete 1");

    db.rows = [];
    await tick(15_000);

    expect(card()).not.toBeInTheDocument();
  });

  it("leaves after a batch Complete whose every reply is lost", async () => {
    vi.mocked(advanceOrder).mockRejectedValue(new Error("offline"));
    await openBoard({ ...READY, payment_status: "not_required" } as BoardOrder);
    await tap("Select");
    await tap("Select all");
    await tap("Complete 1");

    db.rows = [];
    await tick(15_000);

    expect(card()).not.toBeInTheDocument();
  });
});

describe("a batch step's read of the server", () => {
  const done = { success: true, status: "completed" } as const;
  const lost = new Error("offline");

  it.each([
    ["every reply is lost", [lost, lost]],
    ["some replies are lost", [done, lost]],
    ["every order moves", [done, done]],
  ])("is owed exactly once when %s", async (_case, replies) => {
    for (const reply of replies) {
      if (reply instanceof Error)
        vi.mocked(advanceOrder).mockRejectedValueOnce(reply);
      else vi.mocked(advanceOrder).mockResolvedValueOnce(reply);
    }
    const onOwnAction = vi.fn();
    const { result } = renderHook(() => useBatchSelection(onOwnAction));

    await act(() =>
      result.current.advanceSelected(["o1", "o2"], "ready", new Map()),
    );

    expect(onOwnAction).toHaveBeenCalledTimes(1);
  });
});
