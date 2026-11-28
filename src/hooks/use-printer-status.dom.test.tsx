// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePrinterStatus } from "./use-printer-status";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({
      reachable: true,
      printer: {
        display_name: "Counter",
        state: "online",
        hardware_verified: true,
      },
      manage_url: "https://printkit.example/p/1",
    }),
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("usePrinterStatus", () => {
  it("reads on mount and again every 30 seconds", async () => {
    const { result } = renderHook(() => usePrinterStatus("b-1"));
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ kind: "printer" });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reads again when the window regains focus", async () => {
    renderHook(() => usePrinterStatus("b-1"));
    await act(async () => {});
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not read for an unsaved booth", async () => {
    const { result } = renderHook(() => usePrinterStatus(null));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current).toEqual({ kind: "none", manageUrl: null });
  });

  it("shows unreachable when the route fails", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    const { result } = renderHook(() => usePrinterStatus("b-1"));
    await act(async () => {});
    expect(result.current).toEqual({ kind: "unreachable" });
  });

  it("ignores an old booth's answer that lands after the booth changed", async () => {
    let releaseA: (v: unknown) => void = () => {};
    const bodyFor = (name: string) => ({
      ok: true,
      json: async () => ({
        reachable: true,
        printer: {
          display_name: name,
          state: "online",
          hardware_verified: true,
        },
      }),
    });
    fetchMock.mockImplementation((url: string) =>
      url.includes("booth=a")
        ? new Promise((resolve) => {
            releaseA = resolve;
          })
        : Promise.resolve(bodyFor("B printer")),
    );
    const { result, rerender } = renderHook(({ id }) => usePrinterStatus(id), {
      initialProps: { id: "a" },
    });
    await act(async () => {});
    rerender({ id: "b" });
    expect(result.current).toEqual({ kind: "loading" });
    await act(async () => {});
    await act(async () => {
      releaseA(bodyFor("A printer"));
    });
    expect(result.current).toMatchObject({
      kind: "printer",
      printer: { displayName: "B printer" },
    });
  });
});
