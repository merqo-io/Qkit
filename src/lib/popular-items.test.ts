import { describe, expect, it } from "vitest";

import { groupByCategory } from "@/lib/menu-sections";
import type { MenuItem } from "@/lib/types";

import { pickPopularIds, withPopularSection } from "./popular-items";

const menu: MenuItem[] = Array.from({ length: 8 }, (_, i) => ({
  id: `i${i}`,
  name: `i${i}`,
  description: "",
  available: true,
  category: i < 4 ? "hot" : "cold",
}));
// Cold first, so the order on screen differs from the order in the list.
const categories = [
  { id: "cold", label: "Cold" },
  { id: "hot", label: "Hot" },
];
const sales = (quantities: Record<string, number>, orders = 10) => ({
  orders,
  quantities: new Map(Object.entries(quantities)),
});
const top = sales({ i4: 9, i6: 7, i1: 5, i0: 3 });
const tied = sales({ i7: 2, i3: 2, i5: 2, i2: 2 });
const gone = menu.map((it) => ({
  ...it,
  available: it.id !== "i4",
  minOrderQty: it.id === "i7" ? 3 : undefined,
}));
const ranked = sales({ x: 99, i4: 50, i6: 40, i7: 30, i1: 5, i2: 4, i3: 3 });

describe("pickPopularIds", () => {
  it.each([
    ["ranks the three best sellers", menu, top, ["i4", "i6", "i1"]],
    ["breaks ties by shown order", menu, tied, ["i5", "i7", "i2"]],
    ["skips gone, sold-out and short items", gone, ranked, ["i1", "i2", "i3"]],
    ["is empty on a short menu", menu.slice(0, 7), top, []],
    ["is empty on few orders", menu, sales({ i4: 9, i6: 7, i1: 5 }, 9), []],
    ["is empty when under three sold", menu, sales({ i4: 9, i6: 7 }), []],
    ["is empty when sales could not be read", menu, null, []],
  ])("%s", (_, items, history, expected) => {
    const remaining = { i6: items === gone ? 0 : 99, i7: 2 };
    expect(pickPopularIds(items, categories, history, remaining)).toEqual(
      expected,
    );
  });
});

describe("withPopularSection", () => {
  const ids = ["i4", "i6", "i1"];
  const sections = groupByCategory(menu, categories);

  it("puts the picks first and leaves them in their own section", () => {
    const out = withPopularSection(sections, menu, ids);
    expect(out.map((s) => s.label)).toEqual(["Popular", "Cold", "Hot"]);
    expect(out[0].items.map((i) => i.id)).toEqual(ids);
    expect(out[2].items.map((i) => i.id)).toContain("i1");
    expect(new Set(out.map((s) => s.id)).size).toBe(3);
    // A flat menu is headed "Menu" under the picks.
    const flat = withPopularSection(groupByCategory(menu, []), menu, ids);
    expect(flat.map((s) => s.label)).toEqual(["Popular", "Menu"]);
  });

  const own = groupByCategory(menu, [{ id: "hot", label: " popular " }]);
  it.each([
    ["the vendor has their own Popular section", own, ids],
    ["there are no picks", sections, []],
  ])("changes nothing when %s", (_, given, picks) => {
    expect(withPopularSection(given, menu, picks)).toBe(given);
  });
});
