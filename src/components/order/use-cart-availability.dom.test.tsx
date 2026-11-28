// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { Availability } from "@/lib/availability";

const holdCart = vi.fn();
const readAvailability = vi.fn();
vi.mock("@/app/o/[code]/hold-actions", () => ({
  holdCart: (...a: unknown[]) => holdCart(...a),
  readAvailability: (...a: unknown[]) => readAvailability(...a),
}));

import { useCartAvailability } from "./use-cart-availability";

const STOCKED: Availability = {
  remaining: { "item-1": 5 },
  held: {},
  left: null,
  leftHeld: 0,
  maxPerOrder: null,
};
const FRESH: Availability = { ...STOCKED, remaining: { "item-1": 3 } };

beforeEach(() => {
  vi.useFakeTimers();
  holdCart.mockReset().mockResolvedValue(null);
  readAvailability.mockReset().mockResolvedValue(FRESH);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useCartAvailability refresh", () => {
  it("re-reads stock every 30 seconds and shows the answer", async () => {
    const { result } = renderHook(() =>
      useCartAvailability("b-1", STOCKED, []),
    );
    await act(async () => {});
    readAvailability.mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(readAvailability).toHaveBeenCalled();
    expect(result.current.availability).toEqual(FRESH);
  });

  it("re-reads when the window regains focus", async () => {
    renderHook(() => useCartAvailability("b-1", STOCKED, []));
    await act(async () => {});
    readAvailability.mockClear();
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(readAvailability).toHaveBeenCalledTimes(1);
  });

  it("never reads for a booth with no finite stock", async () => {
    renderHook(() =>
      useCartAvailability("b-1", { ...STOCKED, remaining: {} }, []),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(readAvailability).not.toHaveBeenCalled();
  });

  it("keeps the shown counts when a read fails", async () => {
    readAvailability.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() =>
      useCartAvailability("b-1", STOCKED, []),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(result.current.availability).toEqual(STOCKED);
  });
});
