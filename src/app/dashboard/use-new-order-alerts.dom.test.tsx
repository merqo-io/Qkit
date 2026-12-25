// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { playSound } from "@/lib/order-alerts";
import { DEFAULT_BOARD_SETTINGS } from "@/lib/types";
import type { BoardOrder } from "@/lib/types";
import { useNewOrderAlerts } from "./use-new-order-alerts";
import { renderHookWithAlerts } from "./alerts.fixtures";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@/lib/order-alerts", () => ({
  playSound: vi.fn(async () => true),
  fireNewOrderNotification: vi.fn(async () => undefined),
  isAudioSuspended: () => false,
  resumeAudio: vi.fn(),
  unlockAudio: vi.fn(),
  watchAudioState: () => () => undefined,
}));
vi.mock("./alert-number-actions", () => ({ resolveAlertNumbers: vi.fn() }));

function order(id: string, overrides: Partial<BoardOrder> = {}): BoardOrder {
  return {
    id,
    booth_id: "b1",
    order_number: id.replace(/\D/g, "").padStart(4, "0"),
    customer_name: "Priya",
    status: "pending",
    source: "qr",
    created_at: "2026-06-12T04:00:00Z",
    ...overrides,
  } as BoardOrder;
}

function setup(initialOrders: BoardOrder[] = []) {
  return renderHookWithAlerts(() =>
    useNewOrderAlerts({
      boothName: new Map([["b1", "Kopi Corner"]]),
      boardSettings: DEFAULT_BOARD_SETTINGS,
      initialOrders,
    }),
  );
}

type Alerts = ReturnType<typeof setup>["result"];
const see = (alerts: Alerts, ...orders: BoardOrder[]) =>
  act(() => alerts.current.observeOrders(orders));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useNewOrderAlerts", () => {
  it("alerts once when a pay-first order gets its number", () => {
    const { result } = setup();
    see(result, order("o1", { order_number: null }));
    expect(playSound).not.toHaveBeenCalled();
    see(result, order("o1"));
    see(result, order("o1", { status: "confirmed" }));
    see(result, order("o1", { status: "preparing" }));
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith("New order #0001 · Priya");
  });

  it("says nothing about the orders the page was rendered with", () => {
    const initial = [order("o1"), order("o2")];
    const { result } = setup(initial);
    see(result, ...initial);
    expect(playSound).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it.each(["ready", "completed", "cancelled"] as const)(
    "never alerts for an order first seen %s, even once moved back",
    (status) => {
      const { result } = setup();
      see(result, order("o1", { status }));
      see(result, order("o1", { status: "preparing" }));
      expect(playSound).not.toHaveBeenCalled();
    },
  );

  it("chimes once for a batch, with a few toasts and then a summary", () => {
    const { result } = setup();
    see(result, ...["o1", "o2", "o3", "o4", "o5"].map((id) => order(id)));
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast).mock.calls.map(([message]) => message)).toEqual([
      "New order #0001 · Priya",
      "New order #0002 · Priya",
      "New order #0003 · Priya",
      "2 more new orders",
    ]);
  });

  const own = order("o3", { source: "walkup", status: "preparing" });

  it("stays silent for its own walk-up seen after the placement returns", () => {
    vi.useFakeTimers();
    const { result } = setup();
    act(() => result.current.handleWalkupPlacing());
    act(() => result.current.handleWalkupPlaced("b1", "0003"));
    // A board that was cut off can first see the order much later.
    act(() => vi.advanceTimersByTime(10 * 60_000));
    see(result, own);
    see(result, own);
    expect(playSound).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("stays silent for its own walk-up seen while the placement is in flight", () => {
    const { result } = setup();
    act(() => result.current.handleWalkupPlacing());
    see(result, own);
    act(() => result.current.handleWalkupPlaced("b1", "0003"));
    see(result, own);
    expect(playSound).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("alerts for another device's walk-up held during its own placement", () => {
    const { result } = setup();
    act(() => result.current.handleWalkupPlacing());
    see(result, order("o4", { source: "walkup", status: "preparing" }));
    expect(playSound).not.toHaveBeenCalled();
    act(() => result.current.handleWalkupPlaced("b1", "0003"));
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
  });
});
