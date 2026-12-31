// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useScreenWakeLock } from "./use-screen-wake-lock";

function fakeSentinel() {
  const sentinel = Object.assign(new EventTarget(), {
    released: false,
    release: vi.fn(async () => {
      sentinel.released = true;
      sentinel.dispatchEvent(new Event("release"));
    }),
  });
  return sentinel;
}

const request = vi.fn();
let hidden = false;

async function setHidden(next: boolean) {
  hidden = next;
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

async function gesture(type: "pointerup" | "keydown") {
  await act(async () => {
    document.dispatchEvent(new Event(type));
  });
}

async function mount() {
  const view = renderHook(() => useScreenWakeLock());
  await act(async () => {});
  return view;
}

beforeEach(() => {
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  request.mockReset().mockImplementation(async () => fakeSentinel());
  Object.defineProperty(navigator, "wakeLock", {
    configurable: true,
    value: { request },
  });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "wakeLock");
  vi.restoreAllMocks();
});

describe("useScreenWakeLock", () => {
  it("requests a screen lock on mount and releases it on unmount", async () => {
    const sentinel = fakeSentinel();
    request.mockResolvedValueOnce(sentinel);
    const view = await mount();
    expect(request).toHaveBeenCalledExactlyOnceWith("screen");
    view.unmount();
    expect(sentinel.release).toHaveBeenCalledOnce();
    await gesture("pointerup");
    await setHidden(false);
    expect(request).toHaveBeenCalledOnce();
  });

  it("does not request while the page is hidden", async () => {
    hidden = true;
    await mount();
    expect(request).not.toHaveBeenCalled();
    await setHidden(false);
    expect(request).toHaveBeenCalledOnce();
  });

  it("requests again when the page becomes visible", async () => {
    const sentinel = fakeSentinel();
    request.mockResolvedValueOnce(sentinel);
    await mount();
    await setHidden(false);
    expect(request).toHaveBeenCalledOnce();
    hidden = true;
    await act(() => sentinel.release());
    await setHidden(true);
    await setHidden(false);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("releases a lock that arrives after unmount", async () => {
    const sentinel = fakeSentinel();
    let grant = () => {};
    request.mockReturnValueOnce(
      new Promise((resolve) => {
        grant = () => resolve(sentinel);
      }),
    );
    const view = await mount();
    view.unmount();
    await act(async () => grant());
    expect(sentinel.release).toHaveBeenCalledOnce();
  });

  it("holds one lock when effects mount twice", async () => {
    const sentinels = [fakeSentinel(), fakeSentinel()];
    request
      .mockResolvedValueOnce(sentinels[0])
      .mockResolvedValueOnce(sentinels[1]);
    renderHook(() => useScreenWakeLock(), { wrapper: StrictMode });
    await act(async () => {});
    expect(sentinels.filter((s) => !s.released)).toHaveLength(1);
  });

  it("asks again when the page is hidden and shown during a request", async () => {
    let refuse = () => {};
    request.mockReturnValueOnce(
      new Promise((_, reject) => {
        refuse = () => reject(new Error("hidden"));
      }),
    );
    await mount();
    await setHidden(true);
    await setHidden(false);
    expect(request).toHaveBeenCalledOnce();
    await act(async () => refuse());
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("releases a lock that arrives while the page is hidden", async () => {
    const sentinel = fakeSentinel();
    let grant = () => {};
    request.mockReturnValueOnce(
      new Promise((resolve) => {
        grant = () => resolve(sentinel);
      }),
    );
    await mount();
    await setHidden(true);
    await act(async () => grant());
    expect(sentinel.release).toHaveBeenCalledOnce();
    await setHidden(false);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("does nothing where wake lock is unsupported", async () => {
    Reflect.deleteProperty(navigator, "wakeLock");
    const view = await mount();
    await gesture("pointerup");
    view.unmount();
    expect(request).not.toHaveBeenCalled();
  });

  it.each(["pointerup", "keydown"] as const)(
    "retries a refused request on %s, then stops listening",
    async (type) => {
      const sentinel = fakeSentinel();
      request
        .mockRejectedValueOnce(new Error("NotAllowedError"))
        .mockResolvedValueOnce(sentinel);
      await mount();
      await gesture(type);
      expect(request).toHaveBeenCalledTimes(2);
      const added = vi.spyOn(document, "addEventListener");
      await gesture(type);
      expect(request).toHaveBeenCalledTimes(2);
      expect(added).not.toHaveBeenCalled();
    },
  );

  it("stops listening for gestures on unmount", async () => {
    request.mockRejectedValue(new Error("NotAllowedError"));
    const view = await mount();
    view.unmount();
    await gesture("pointerup");
    expect(request).toHaveBeenCalledOnce();
  });

  it("swallows a rejected release", async () => {
    const sentinel = fakeSentinel();
    sentinel.release.mockRejectedValueOnce(new Error("gone"));
    request.mockResolvedValueOnce(sentinel);
    const view = await mount();
    view.unmount();
    await act(async () => {});
    expect(sentinel.release).toHaveBeenCalledOnce();
  });
});
