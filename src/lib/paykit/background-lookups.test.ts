import { describe, expect, it, vi } from "vitest";
import {
  backgroundLookupState,
  takeBackgroundLookup,
  takeBackgroundLookupState,
  takeLateBackgroundLookup,
} from "./background-lookups";

const { rateLimitStrict, rateLimitStrictState, rateLimitState } = vi.hoisted(
  () => ({
    rateLimitStrict: vi.fn(),
    rateLimitStrictState: vi.fn(),
    rateLimitState: vi.fn(),
  }),
);
vi.mock("@/lib/rate-limit", () => ({
  rateLimitStrict,
  rateLimitStrictState,
  rateLimitState,
}));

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

describe("the unpaid cancel's view of the cap", () => {
  it("takes from and looks at the same bucket", async () => {
    rateLimitStrictState.mockResolvedValueOnce("full");
    rateLimitState.mockResolvedValueOnce("error");
    await expect(takeBackgroundLookupState()).resolves.toBe("full");
    await expect(backgroundLookupState()).resolves.toBe("error");
    for (const limiter of [rateLimitStrictState, rateLimitState])
      expect(limiter).toHaveBeenLastCalledWith(
        "paykit-background-lookup",
        60,
        60,
      );
  });
});
