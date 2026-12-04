import { describe, expect, it } from "vitest";
import { formatDisplayName } from "./display-name";

describe("formatDisplayName", () => {
  it("returns undefined for empty, blank or missing names", () => {
    expect(formatDisplayName(null)).toBeUndefined();
    expect(formatDisplayName(undefined)).toBeUndefined();
    expect(formatDisplayName("   ")).toBeUndefined();
  });

  it("keeps only the first word", () => {
    expect(formatDisplayName("  Ada   Lovelace ")).toBe("Ada");
  });

  it("keeps a name of exactly 12 characters", () => {
    expect(formatDisplayName("abcdefghijkl")).toBe("abcdefghijkl");
  });

  it("truncates longer names with an ellipsis", () => {
    expect(formatDisplayName("abcdefghijklm")).toBe("abcdefghijkl…");
  });

  it("counts code points, not UTF-16 units", () => {
    expect(formatDisplayName("😀".repeat(13))).toBe(`${"😀".repeat(12)}…`);
  });
});
