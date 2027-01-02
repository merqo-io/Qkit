import { describe, expect, it } from "vitest";

import { groupByCategory } from "@/lib/menu-sections";
import type { MenuItem } from "@/lib/types";

import { pickPopularIds, withPopularSection } from "./popular-items";

const item = (id: string, over: Partial<MenuItem> = {}): MenuItem => ({
  id,
  name: id,
  description: "",
  available: true,
  ...over,
});
const menu = Array.from({ length: 8 }, (_, i) => item(`i${i}`));
const sales = (quantities: Record<string, number>, orders = 10) => ({
  orders,
  quantities: new Map(Object.entries(quantities)),
});
const top = sales({ i4: 9, i6: 7, i1: 5, i0: 3 });

describe("pickPopularIds", () => {
  it("ranks the three best sellers", () => {
    expect(pickPopularIds(menu, [], top, {})).toEqual(["i4", "i6", "i1"]);
  });

  it("breaks ties by the order the menu shows items in", () => {
    const tied = sales({ i7: 2, i3: 2, i5: 2, i2: 2 });
    expect(pickPopularIds(menu, [], tied, {})).toEqual(["i2", "i3", "i5"]);
    const sectioned = menu.map((it) =>
      it.id === "i7" ? { ...it, category: "first" } : it,
    );
    expect(
      pickPopularIds(sectioned, [{ id: "first", label: "First" }], tied, {}),
    ).toEqual(["i7", "i2", "i3"]);
  });

  it("skips items that are gone, sold out or out of stock", () => {
    const items = [
      ...menu.slice(0, 4),
      item("i4", { available: false }),
      menu[5],
      menu[6],
      item("i7", { minOrderQty: 3 }),
    ];
    const ranked = sales({
      removed: 99,
      i4: 50,
      i6: 40,
      i7: 30,
      i1: 5,
      i2: 4,
      i3: 3,
    });
    expect(pickPopularIds(items, [], ranked, { i6: 0, i7: 2 })).toEqual([
      "i1",
      "i2",
      "i3",
    ]);
  });

  it.each([
    ["the menu is short", menu.slice(0, 7), top],
    ["there are too few orders", menu, sales({ i4: 9, i6: 7, i1: 5 }, 9)],
    ["fewer than three items sold", menu, sales({ i4: 9, i6: 7 })],
    ["the sales could not be read", menu, null],
  ])("picks nothing when %s", (_, items, history) => {
    expect(pickPopularIds(items, [], history, {})).toEqual([]);
  });
});

describe("withPopularSection", () => {
  const ids = ["i4", "i6", "i1"];
  const categories = [
    { id: "hot", label: "Hot" },
    { id: "cold", label: "Cold" },
  ];
  const items = menu.map((it, i) => ({
    ...it,
    category: i < 4 ? "hot" : "cold",
  }));

  it("puts the picks first and leaves them in their own section", () => {
    const out = withPopularSection(
      groupByCategory(items, categories),
      items,
      ids,
    );
    expect(out.map((s) => s.label)).toEqual(["Popular", "Hot", "Cold"]);
    expect(out[0].items.map((i) => i.id)).toEqual(ids);
    expect(out[1].items.map((i) => i.id)).toContain("i1");
    expect(new Set(out.map((s) => s.id)).size).toBe(3);
  });

  it("heads the rest of a flat menu with Menu", () => {
    const out = withPopularSection(groupByCategory(menu, []), menu, ids);
    expect(out.map((s) => s.label)).toEqual(["Popular", "Menu"]);
  });

  it("leaves a vendor's own Popular section as the only one", () => {
    const own = groupByCategory(items, [
      { id: "hot", label: " popular " },
      categories[1],
    ]);
    expect(withPopularSection(own, items, ids)).toBe(own);
  });

  it("changes nothing without picks", () => {
    const sections = groupByCategory(items, categories);
    expect(withPopularSection(sections, items, [])).toBe(sections);
  });
});
