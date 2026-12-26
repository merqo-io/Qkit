// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { BoardSettings } from "@/lib/types";
import { useOrderSweeps } from "./use-board-lifecycle";
import { reconcilePrintStatuses } from "./print-reconcile-actions";

vi.mock("./order-sweep-actions", () => ({
  sweepReadyOrders: vi.fn(),
  sweepAbandonedPayments: vi.fn(),
  sweepExpiredPendingOrders: vi.fn(),
  reconcilePayments: vi.fn(),
}));
vi.mock("./print-reconcile-actions", () => ({
  reconcilePrintStatuses: vi.fn(),
}));

describe("useOrderSweeps", () => {
  it("asks for a print reconcile while the board is open", async () => {
    vi.useFakeTimers();
    const settings = {
      ready_auto_clear_min: null,
      pending_expire_min: null,
    } as BoardSettings;
    const { unmount } = renderHook(() => useOrderSweeps(settings));

    await vi.advanceTimersByTimeAsync(30_000);

    expect(reconcilePrintStatuses).toHaveBeenCalled();
    unmount();
    vi.useRealTimers();
  });
});
