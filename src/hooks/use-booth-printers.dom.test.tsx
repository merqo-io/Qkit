// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useBoothPrinters } from "./use-booth-printers";

const fetchMock = vi.fn();

const ok = (name: string) => ({
  ok: true,
  json: async () => ({
    reachable: true,
    printer: {
      display_name: name,
      connector: "cloud",
      state: "online",
      hardware_verified: true,
    },
  }),
});

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(ok("Counter"));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useBoothPrinters", () => {
  it("makes no request with no booth", async () => {
    renderHook(() => useBoothPrinters([]));
    await advance(120_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads each booth on mount and every 60 seconds", async () => {
    renderHook(() => useBoothPrinters(["a", "b"]));
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(59_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("reads a newly added booth at once and keeps the answers it has", async () => {
    const { result, rerender } = renderHook(
      ({ ids }) => useBoothPrinters(ids),
      { initialProps: { ids: ["a"] } },
    );
    await advance(0);
    rerender({ ids: ["a", "b"] });
    expect(result.current[0]).toMatchObject({ kind: "printer" });
    expect(result.current[1]).toEqual({ kind: "loading" });
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]![0]).toContain("booth=b");
    rerender({ ids: ["b"] });
    rerender({ ids: ["a"] });
    expect(result.current[0]).toMatchObject({ kind: "printer" });
  });

  it("keeps the last good answer for 150s of failures, then drops it", async () => {
    const { result } = renderHook(() => useBoothPrinters(["a"]));
    await advance(0);
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    await advance(120_000);
    expect(result.current[0]).toMatchObject({ kind: "printer" });
    await advance(60_000);
    expect(result.current[0]).toEqual({ kind: "unreachable" });
  });

  it("gives up on a hung request after 15 seconds and reads again", async () => {
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener("abort", () => reject(new Error("x")));
        }),
    );
    const { result } = renderHook(() => useBoothPrinters(["a"]));
    await advance(15_000);
    expect(result.current[0]).toEqual({ kind: "unreachable" });
    await advance(45_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not overlap reads of one booth", async () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    renderHook(() => useBoothPrinters(["a"]));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
