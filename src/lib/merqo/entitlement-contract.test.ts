import { describe, expect, it } from "vitest";
import { entitlementPayloadSchema } from "./entitlement-contract";

const base = {
  email: "v@example.com",
  kit: "qkit",
  tier: "qkit",
  founder: false,
  stats_window: "90d",
  event_pass: null,
  valid_until: null,
  issued_at: "2027-01-01T00:00:00Z",
};

describe("entitlementPayloadSchema tier", () => {
  it("normalises the legacy starter tier to qkit", () => {
    const parsed = entitlementPayloadSchema.safeParse({
      ...base,
      tier: "starter",
    });
    expect(parsed.success && parsed.data.tier).toBe("qkit");
  });

  it("keeps free and qkit as sent", () => {
    for (const tier of ["free", "qkit"] as const) {
      const parsed = entitlementPayloadSchema.safeParse({ ...base, tier });
      expect(parsed.success && parsed.data.tier).toBe(tier);
    }
  });

  it("still rejects paid for qkit", () => {
    expect(
      entitlementPayloadSchema.safeParse({ ...base, tier: "paid" }).success,
    ).toBe(false);
  });
});
