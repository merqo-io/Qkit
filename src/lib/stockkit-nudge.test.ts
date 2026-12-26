import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nudgeStockkitSales } from "./stockkit-nudge";

const { afterMock } = vi.hoisted(() => ({ afterMock: vi.fn() }));
vi.mock("next/server", () => ({ after: afterMock }));

const fetchMock = vi.fn();
const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

const run = () => (afterMock.mock.calls[0][0] as () => Promise<void>)();

beforeEach(() => {
  afterMock.mockReset();
  errorSpy.mockClear();
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("STOCKKIT_BASE_URL", "https://stockkit.test");
  vi.stubEnv("STOCKKIT_SYNC_SECRET", "s3cret");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("nudgeStockkitSales", () => {
  it.each(["STOCKKIT_BASE_URL", "STOCKKIT_SYNC_SECRET"])(
    "does nothing, quietly, when %s is unset",
    (name) => {
      vi.stubEnv(name, "");
      nudgeStockkitSales("v1");
      expect(afterMock).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    },
  );

  it("posts the vendor id after the response", async () => {
    nudgeStockkitSales("v1");
    expect(fetchMock).not.toHaveBeenCalled();
    await run();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://stockkit.test/api/qkit/sales-sync",
      expect.objectContaining({
        method: "POST",
        headers: {
          Authorization: "Bearer s3cret",
          "content-type": "application/json",
        },
        body: JSON.stringify({ vendor_id: "v1" }),
        signal: expect.any(AbortSignal),
      }),
    );
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("logs a non-2xx response without the secret or vendor", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    nudgeStockkitSales("v1");
    await run();
    expect(errorSpy).toHaveBeenCalledWith("nudgeStockkitSales failed", 500);
  });

  it("swallows a timeout or network failure", async () => {
    fetchMock.mockRejectedValue(new DOMException("s3cret", "TimeoutError"));
    nudgeStockkitSales("v1");
    await expect(run()).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledWith(
      "nudgeStockkitSales failed",
      "TimeoutError",
    );
  });

  it("does not throw when after() has no request scope", () => {
    afterMock.mockImplementation(() => {
      throw new Error("outside a request scope");
    });
    expect(() => nudgeStockkitSales("v1")).not.toThrow();
    expect(errorSpy).toHaveBeenCalled();
  });
});
