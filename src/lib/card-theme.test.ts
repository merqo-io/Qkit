import { describe, expect, it } from "vitest";
import { cardThemeSchema, effectiveCardTheme } from "./card-theme";

describe("effectiveCardTheme", () => {
  it("draws the stored theme for an entitled vendor", () => {
    expect(effectiveCardTheme("ticket", true)).toBe("ticket");
    expect(effectiveCardTheme("receipt", true)).toBe("receipt");
  });

  it("falls back to clean when the plan does not include card themes", () => {
    expect(effectiveCardTheme("ticket", false)).toBe("clean");
    expect(effectiveCardTheme("receipt", false)).toBe("clean");
  });

  it("falls back to clean for a missing or unknown value", () => {
    expect(effectiveCardTheme(undefined, true)).toBe("clean");
    expect(effectiveCardTheme("neon", true)).toBe("clean");
  });
});

describe("cardThemeSchema", () => {
  it("accepts only the three themes", () => {
    expect(cardThemeSchema.safeParse("receipt").success).toBe(true);
    expect(cardThemeSchema.safeParse("neon").success).toBe(false);
  });
});
