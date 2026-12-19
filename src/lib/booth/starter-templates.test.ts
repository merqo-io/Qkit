import { describe, expect, it } from "vitest";
import { menuItemsInputSchema } from "@/lib/schemas";
import {
  onboardingInputSchema,
  STARTER_TEMPLATE_KEYS,
  STARTER_TEMPLATE_META,
  starterMenuItems,
} from "./starter-templates";

describe("starterMenuItems", () => {
  it.each(STARTER_TEMPLATE_KEYS)("%s: 3 to 5 valid items", (key) => {
    const items = starterMenuItems(key);
    expect(items.length).toBeGreaterThanOrEqual(3);
    expect(items.length).toBeLessThanOrEqual(5);
    expect(menuItemsInputSchema.safeParse(items).success).toBe(true);
  });

  it.each(STARTER_TEMPLATE_KEYS)("%s: has an option group", (key) => {
    const groups = starterMenuItems(key).flatMap((i) => i.option_groups ?? []);
    expect(groups.length).toBeGreaterThanOrEqual(1);
    for (const g of groups) expect(g.choices.length).toBeGreaterThanOrEqual(2);
  });

  it.each(["services", "merch", "other"] as const)(
    "%s: never mentions food",
    (key) => {
      const text = JSON.stringify(starterMenuItems(key)).toLowerCase();
      expect(text).not.toMatch(/food|meal|eat|cup/);
    },
  );

  it("drinks keeps the sample drinks", () => {
    expect(starterMenuItems("drinks").map((i) => i.name)).toEqual([
      "Kopi",
      "Teh",
      "Milo",
    ]);
  });

  it("gives fresh ids every call", () => {
    const ids = (k: "merch") =>
      starterMenuItems(k).flatMap((i) => [
        i.id,
        ...(i.option_groups ?? []).map((g) => g.id),
      ]);
    const all = [...ids("merch"), ...ids("merch")];
    expect(new Set(all).size).toBe(all.length);
  });

  it("has a label for every key", () => {
    for (const key of STARTER_TEMPLATE_KEYS) {
      expect(STARTER_TEMPLATE_META[key].label.length).toBeGreaterThan(0);
    }
  });
});

describe("onboardingInputSchema", () => {
  it("accepts a known booth type", () => {
    expect(
      onboardingInputSchema.safeParse({ name: "A", boothType: "merch" })
        .success,
    ).toBe(true);
  });

  it("rejects an unknown or missing booth type", () => {
    expect(
      onboardingInputSchema.safeParse({ name: "A", boothType: "nope" }).success,
    ).toBe(false);
    expect(onboardingInputSchema.safeParse({ name: "A" }).success).toBe(false);
  });
});
