import { describe, expect, it } from "vitest";
import { paymentStepOf } from "./payment-step";

describe("paymentStepOf", () => {
  it.each([
    ["none", true, "missing"],
    ["none", false, "notNeeded"],
    ["unreachable", true, "unknown"],
    ["unreachable", false, "notNeeded"],
    ["paynow", true, "ready"],
    ["link", true, "ready"],
    ["image", true, "ready"],
    ["paynow", false, "off"],
    ["link", false, "off"],
    ["image", false, "off"],
  ] as const)("maps %s with switch %s to %s", (state, takes, step) => {
    expect(paymentStepOf(state, takes)).toBe(step);
  });
});
