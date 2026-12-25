import { describe, expect, it, vi } from "vitest";
import {
  takeBackgroundLookup,
  takeLateBackgroundLookup,
} from "./background-lookups";

const rateLimitStrict = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rate-limit", () => ({ rateLimitStrict }));

describe("takeBackgroundLookup", () => {
  it.each([true, false])(
    "draws on the one fail-closed cap and answers %s",
    async (allowed) => {
      rateLimitStrict.mockResolvedValueOnce(allowed);
      await expect(takeBackgroundLookup()).resolves.toBe(allowed);
      expect(rateLimitStrict).toHaveBeenLastCalledWith(
        "paykit-background-lookup",
        60,
        60,
      );
    },
  );
});

describe("takeLateBackgroundLookup", () => {
  it("draws on its own smaller cap", async () => {
    rateLimitStrict.mockResolvedValueOnce(true);
    await expect(takeLateBackgroundLookup()).resolves.toBe(true);
    expect(rateLimitStrict).toHaveBeenLastCalledWith(
      "paykit-background-late",
      15,
      60,
    );
  });
});
