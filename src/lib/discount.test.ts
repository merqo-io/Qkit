import { describe, expect, it } from "vitest";
import {
  computeDiscountCents,
  createDiscountCodeSchema,
  describeDiscount,
  discountErrorMessage,
  expiryInstant,
  normalizeCode,
} from "./discount";

describe("computeDiscountCents", () => {
  it("rounds a percent discount down", () => {
    expect(computeDiscountCents("percent", 10, 1999)).toBe(199);
    expect(computeDiscountCents("percent", 33, 1000)).toBe(330);
  });

  it("converts a fixed dollar value to cents", () => {
    expect(computeDiscountCents("fixed", 2.5, 1000)).toBe(250);
  });

  it("never exceeds the subtotal", () => {
    expect(computeDiscountCents("fixed", 50, 1000)).toBe(1000);
    expect(computeDiscountCents("percent", 100, 1234)).toBe(1234);
  });

  it("is zero for an empty subtotal or a non-positive value", () => {
    expect(computeDiscountCents("percent", 10, 0)).toBe(0);
    expect(computeDiscountCents("fixed", 0, 500)).toBe(0);
  });
});

describe("normalizeCode", () => {
  it("trims and uppercases", () => {
    expect(normalizeCode("  ten10 ")).toBe("TEN10");
  });
});

describe("discountErrorMessage", () => {
  it("maps each discount raise to its customer copy", () => {
    expect(discountErrorMessage("DISCOUNT_EXPIRED: code expired")).toBe(
      "Code expired",
    );
    expect(discountErrorMessage("DISCOUNT_USED_UP: code used up")).toBe(
      "This code has been used up",
    );
    expect(discountErrorMessage("DISCOUNT_INVALID: code not valid")).toBe(
      "Code not valid",
    );
  });

  it("leaves other errors alone", () => {
    expect(discountErrorMessage("ORDER_SOLD_OUT")).toBeNull();
  });
});

describe("describeDiscount", () => {
  it("formats both kinds", () => {
    expect(describeDiscount("percent", 10)).toBe("10% off");
    expect(describeDiscount("fixed", 2)).toBe("$2.00 off");
  });
});

describe("expiryInstant", () => {
  it("is the end of that day in Singapore", () => {
    expect(expiryInstant("2027-01-05")).toBe("2027-01-05T15:59:59.000Z");
    expect(expiryInstant("")).toBeNull();
    expect(expiryInstant(undefined)).toBeNull();
  });
});

describe("createDiscountCodeSchema", () => {
  const base = { code: "ten10", kind: "percent", value: "10" };

  it("uppercases the code and coerces numbers", () => {
    const parsed = createDiscountCodeSchema.parse({ ...base, maxUses: "5" });
    expect(parsed).toMatchObject({ code: "TEN10", value: 10, maxUses: 5 });
  });

  it("treats a blank usage cap as no cap", () => {
    expect(
      createDiscountCodeSchema.parse({ ...base, maxUses: "" }).maxUses,
    ).toBeUndefined();
  });

  it("rejects a percent above 100 or below 1", () => {
    expect(
      createDiscountCodeSchema.safeParse({ ...base, value: "150" }).success,
    ).toBe(false);
    expect(
      createDiscountCodeSchema.safeParse({ ...base, value: "0.5" }).success,
    ).toBe(false);
  });

  it("rejects a non-positive fixed value and a bad code", () => {
    expect(
      createDiscountCodeSchema.safeParse({
        ...base,
        kind: "fixed",
        value: "0",
      }).success,
    ).toBe(false);
    expect(
      createDiscountCodeSchema.safeParse({ ...base, code: "a b" }).success,
    ).toBe(false);
  });
});
