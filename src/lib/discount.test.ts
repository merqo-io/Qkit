import { describe, expect, it, vi } from "vitest";
import {
  computeDiscountCents,
  createDiscountCodeSchema,
  describeDiscount,
  discountErrorMessage,
  expiryInstant,
  freeItemIssue,
  normalizeCode,
  previewLines,
  previewLinesSchema,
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

  it("names the free item", () => {
    expect(describeDiscount("free_item", null, "Latte")).toBe("Free: Latte");
  });
});

describe("previewLines", () => {
  it("keeps only the fields preview_discount reads and defaults options", () => {
    expect(
      previewLines([
        { menuItemId: "a", quantity: 2 },
        {
          menuItemId: "b",
          quantity: 1,
          options: [{ group: "Size", choice: "L" }],
        },
      ]),
    ).toEqual([
      { menuItemId: "a", quantity: 2, options: [] },
      {
        menuItemId: "b",
        quantity: 1,
        options: [{ group: "Size", choice: "L" }],
      },
    ]);
  });

  it("is accepted by previewLinesSchema, which refuses a zero quantity", () => {
    expect(
      previewLinesSchema.safeParse(
        previewLines([{ menuItemId: "a", quantity: 1 }]),
      ).success,
    ).toBe(true);
    expect(
      previewLinesSchema.safeParse([{ menuItemId: "a", quantity: 0 }]).success,
    ).toBe(false);
  });
});

describe("freeItemIssue", () => {
  const menu = [
    {
      id: "latte",
      name: "Latte",
      description: "",
      available: true,
      price_cents: 550,
    },
    { id: "water", name: "Water", description: "", available: true },
  ] satisfies Parameters<typeof freeItemIssue>[0];

  it("accepts a priced item and rejects a missing or unpriced one", () => {
    expect(freeItemIssue(menu, "latte")).toBeNull();
    expect(freeItemIssue(menu, "ghost")).toMatch(/menu/);
    expect(freeItemIssue(menu, "water")).toMatch(/no price/);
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

  const BOOTH = "6f1c1c3e-3b53-4f6e-9a0e-6a3a5a0b7a11";

  it("accepts a free item code with a booth and item and no value", () => {
    const parsed = createDiscountCodeSchema.parse({
      code: "freelatte",
      kind: "free_item",
      value: "",
      boothId: BOOTH,
      itemId: "latte",
    });
    expect(parsed).toMatchObject({ kind: "free_item", boothId: BOOTH });
    expect(parsed.value).toBeUndefined();
  });

  it("requires a booth and an item for a free item code", () => {
    const free = { code: "freelatte", kind: "free_item" };
    expect(
      createDiscountCodeSchema.safeParse({ ...free, itemId: "latte" }).success,
    ).toBe(false);
    expect(
      createDiscountCodeSchema.safeParse({ ...free, boothId: BOOTH }).success,
    ).toBe(false);
  });

  it("requires a value for percent and fixed codes", () => {
    for (const kind of ["percent", "fixed"]) {
      expect(
        createDiscountCodeSchema.safeParse({ code: "ten10", kind, value: "" })
          .success,
      ).toBe(false);
    }
  });

  it("allows an optional booth on percent and fixed codes and rejects a bad id", () => {
    expect(
      createDiscountCodeSchema.parse({ ...base, boothId: BOOTH }).boothId,
    ).toBe(BOOTH);
    expect(
      createDiscountCodeSchema.safeParse({ ...base, boothId: "nope" }).success,
    ).toBe(false);
    expect(
      createDiscountCodeSchema.parse({ ...base, boothId: "" }).boothId,
    ).toBeUndefined();
  });
});

describe("createDiscountCodeSchema last day", () => {
  const input = { code: "ten10", kind: "percent", value: "10" };
  const parse = (expiresOn: string) =>
    createDiscountCodeSchema.safeParse({ ...input, expiresOn });

  it("judges a past day on the Singapore calendar", () => {
    vi.useFakeTimers();
    // 00:30 on 5 Jan in Singapore, still 4 Jan in UTC.
    vi.setSystemTime(new Date("2027-01-04T16:30:00Z"));
    expect(parse("2027-01-04").error?.issues[0]?.message).toBe(
      "Pick a last day that is today or later",
    );
    expect(parse("2027-01-05").success).toBe(true);
    expect(parse("").success).toBe(true);
    vi.useRealTimers();
  });
});
