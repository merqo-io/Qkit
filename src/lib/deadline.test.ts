import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { withDeadline } from "./deadline";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("withDeadline", () => {
  it("passes a prompt answer through", async () => {
    await expect(withDeadline(Promise.resolve(1), 0, "read")).resolves.toBe(1);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("answers the fallback and logs when the work fails", async () => {
    await expect(
      withDeadline(Promise.reject(new Error("x")), 0, "read"),
    ).resolves.toBe(0);
    expect(console.error).toHaveBeenCalledWith("read request failed");
  });

  it("stops waiting for a read that never answers", async () => {
    const answer = withDeadline(new Promise<number>(() => {}), 0, "read");
    await vi.advanceTimersByTimeAsync(5000);
    await expect(answer).resolves.toBe(0);
    expect(console.error).toHaveBeenCalledWith("read timed out");
  });
});
