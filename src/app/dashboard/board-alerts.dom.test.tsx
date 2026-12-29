// @vitest-environment jsdom
import { act, screen } from "@testing-library/react";
import { renderWithAlerts as render } from "./alerts.fixtures";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@merqo/ui/primitives";
import { toast } from "sonner";
import { playSound } from "@/lib/order-alerts";
import { DEFAULT_BOARD_SETTINGS } from "@/lib/types";
import type { BoardOrder } from "@/lib/types";
import { RealtimeOrderBoard } from "./realtime-order-board";

// Alerts across the board's three ways of learning about an order: a realtime
// event, a refetch and a refreshed server render.
const realtime = vi.hoisted(() => ({
  emit: undefined as ((payload: unknown) => void) | undefined,
  status: undefined as ((status: string) => void) | undefined,
  rows: [] as unknown[],
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => {
    const query = {
      select: () => query,
      in: () => query,
      not: () => query,
      order: () => query,
      gt: () => ({
        limit: () => Promise.resolve({ data: [], error: null }),
      }),
      limit: () => Promise.resolve({ data: realtime.rows, error: null }),
    };
    const channel = {
      on: (_event: string, _filter: unknown, cb: (p: unknown) => void) => {
        realtime.emit = cb;
        return channel;
      },
      subscribe: (cb: (status: string) => void) => {
        realtime.status = cb;
        return channel;
      },
    };
    return {
      rpc: vi.fn(async () => ({ data: 0, error: null })),
      from: () => query,
      channel: () => channel,
      removeChannel: () => {},
    };
  },
}));
const audio = vi.hoisted(() => ({ suspended: false }));
vi.mock("@/lib/order-alerts", () => ({
  playSound: vi.fn(async () => true),
  fireNewOrderNotification: vi.fn(async () => undefined),
  isAudioSuspended: () => audio.suspended,
  watchAudioState: () => () => undefined,
  unlockAudio: vi.fn(),
  resumeAudio: vi.fn(),
}));
vi.mock("./alert-number-actions", () => ({
  resolveAlertNumbers: vi.fn(async () => ({})),
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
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
vi.mock("./print-reconcile-actions", () => ({
  reconcilePrintStatuses: vi.fn(),
}));
vi.mock("./order-sweep-actions", () => ({
  sweepReadyOrders: vi.fn(),
  sweepAbandonedPayments: vi.fn(),
  reconcilePayments: vi.fn(),
}));
vi.mock("./order-advance-actions", () => ({
  advanceOrder: vi.fn(),
  revertOrderAdvance: vi.fn(),
}));

const BOOTHS = [{ id: "b1", name: "Kopi Corner", is_active: true, open: true }];

const ORDER: BoardOrder = {
  id: "o1",
  booth_id: "b1",
  order_number: "0001",
  customer_name: "Priya",
  items: [{ menuItemId: "m1", name: "Flat White", quantity: 1 }],
  status: "pending",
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
};

const board = (initialOrders: BoardOrder[]) => (
  <RealtimeOrderBoard
    booths={BOOTHS}
    initialOrders={initialOrders}
    boardSettings={DEFAULT_BOARD_SETTINGS}
  />
);
const mount = (initialOrders: BoardOrder[] = []) =>
  render(board(initialOrders), { wrapper: TooltipProvider });
const emit = (eventType: string, row: BoardOrder) =>
  act(() => realtime.emit?.({ eventType, new: row, old: {} }));
const subscribe = (status: string) =>
  act(async () => realtime.status?.(status));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  realtime.rows = [];
  audio.suspended = false;
});

describe("RealtimeOrderBoard new-order alerts", () => {
  it("alerts once when the number arrives in a later update", () => {
    mount();
    emit("INSERT", { ...ORDER, order_number: null });
    expect(playSound).not.toHaveBeenCalled();
    emit("UPDATE", ORDER);
    emit("UPDATE", { ...ORDER, status: "preparing" });
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("alerts once for an order a reconnect finds, despite a late echo", async () => {
    mount();
    await subscribe("SUBSCRIBED");
    await subscribe("CHANNEL_ERROR");
    realtime.rows = [ORDER];
    await subscribe("SUBSCRIBED");
    emit("INSERT", ORDER);
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("alerts once for an order a refreshed server render brings in", () => {
    const { rerender } = mount();
    rerender(board([ORDER]));
    rerender(board([ORDER]));
    emit("INSERT", ORDER);
    expect(playSound).toHaveBeenCalledTimes(1);
  });

  it("is quiet about the orders it opened with", async () => {
    realtime.rows = [ORDER];
    mount([ORDER]);
    await subscribe("SUBSCRIBED");
    emit("UPDATE", { ...ORDER, status: "preparing" });
    expect(playSound).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("RealtimeOrderBoard sound chip", () => {
  it.each([
    [DEFAULT_BOARD_SETTINGS.sound_id, 1],
    ["none" as const, 0],
  ])("with sound %s shows %s chip while muted", (sound_id, count) => {
    audio.suspended = true;
    render(
      <RealtimeOrderBoard
        booths={BOOTHS}
        initialOrders={[]}
        boardSettings={{ ...DEFAULT_BOARD_SETTINGS, sound_id }}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.queryAllByRole("button", { name: "Enable sound" }),
    ).toHaveLength(count);
  });
});
