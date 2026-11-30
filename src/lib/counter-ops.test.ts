import { describe, expect, it, vi } from "vitest";
import { vendorHasCounterOps } from "./counter-ops";

type Client = Parameters<typeof vendorHasCounterOps>[0];

const NOW = Date.parse("2026-11-03T00:00:00Z");

function entitlementClient(result: { data: unknown; error: unknown }) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: () => Promise.resolve(result) }),
      }),
    }),
  } as unknown as Client;
}

const row = (over: Record<string, unknown> = {}) => ({
  tier: "free",
  founder: false,
  stats_window: "24h",
  event_pass_starts_at: null,
  event_pass_ends_at: null,
  valid_until: null,
  ...over,
});

describe("vendorHasCounterOps", () => {
  it("is false with no cached entitlement", async () => {
    const c = entitlementClient({ data: null, error: null });
    expect(await vendorHasCounterOps(c, "v", NOW)).toBe(false);
  });

  it("is false on free, true on qkit", async () => {
    for (const [tier, expected] of [
      ["free", false],
      ["qkit", true],
    ] as const) {
      const c = entitlementClient({ data: row({ tier }), error: null });
      expect(await vendorHasCounterOps(c, "v", NOW)).toBe(expected);
    }
  });

  it("is true during a running Event Pass only", async () => {
    const pass = (start: number, end: number) =>
      entitlementClient({
        data: row({
          event_pass_starts_at: new Date(NOW + start).toISOString(),
          event_pass_ends_at: new Date(NOW + end).toISOString(),
        }),
        error: null,
      });
    expect(await vendorHasCounterOps(pass(-1000, 1000), "v", NOW)).toBe(true);
    expect(await vendorHasCounterOps(pass(1000, 2000), "v", NOW)).toBe(false);
    expect(await vendorHasCounterOps(pass(-2000, -1000), "v", NOW)).toBe(false);
  });

  it("is false once a qkit tier has lapsed", async () => {
    const c = entitlementClient({
      data: row({
        tier: "qkit",
        valid_until: new Date(NOW - 1000).toISOString(),
      }),
      error: null,
    });
    expect(await vendorHasCounterOps(c, "v", NOW)).toBe(false);
  });

  it("fails closed and logs when the read errors", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const c = entitlementClient({ data: null, error: { message: "down" } });
    expect(await vendorHasCounterOps(c, "v", NOW)).toBe(false);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
