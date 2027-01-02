import { groupByCategory, type MenuSection } from "@/lib/menu-sections";
import { remainingFor, type Remaining } from "@/lib/stock";
import type { MenuCategory, MenuItem } from "@/lib/types";

// A shortlist, not a second menu.
const POPULAR_COUNT = 3;
// On a shorter menu everything is already in view, so a shortlist only repeats it.
const MIN_MENU_ITEMS = 8;
// Fewer orders than this say who came first, not what sells.
const MIN_ORDERS = 10;

const POPULAR_LABEL = "Popular";
// Cannot collide with a vendor's category id, which is a UUID.
const POPULAR_SECTION_ID = "popular-picks";

/** What the booth's recent orders sold: how many orders, and units per item. */
export interface PopularSales {
  orders: number;
  quantities: Map<string, number>;
}

function orderable(item: MenuItem, remaining: Remaining): boolean {
  const left = remainingFor(remaining, item.id);
  return item.available && (left === null || left >= (item.minOrderQty ?? 1));
}

/** The best sellers still on the menu, most sold first, ties in menu order.
 * Empty unless the menu and the history are big enough to mean something. */
export function pickPopularIds(
  items: MenuItem[],
  categories: MenuCategory[],
  sales: PopularSales | null,
  remaining: Remaining,
): string[] {
  if (!sales || items.length < MIN_MENU_ITEMS || sales.orders < MIN_ORDERS)
    return [];
  const sold = (item: MenuItem) => sales.quantities.get(item.id) ?? 0;
  const ranked = groupByCategory(items, categories)
    .flatMap((section) => section.items)
    .filter((item) => sold(item) > 0 && orderable(item, remaining))
    // A stable sort, so equal sellers keep the order the menu shows them in.
    .sort((a, b) => sold(b) - sold(a));
  if (ranked.length < POPULAR_COUNT) return [];
  return ranked.slice(0, POPULAR_COUNT).map((item) => item.id);
}

/** `sections` with the best sellers first; the items stay in their own section
 * too. A vendor's own "Popular" section stands as it is. */
export function withPopularSection(
  sections: MenuSection[],
  items: MenuItem[],
  popularIds: string[],
): MenuSection[] {
  const picks = popularIds.flatMap(
    (id) => items.find((item) => item.id === id) ?? [],
  );
  const taken = sections.some(
    (s) => s.label.trim().toLowerCase() === POPULAR_LABEL.toLowerCase(),
  );
  if (picks.length === 0 || taken) return sections;
  // A menu with one section was headed "Menu", and stays so under the picks.
  const rest =
    sections.length === 1 ? [{ ...sections[0], label: "Menu" }] : sections;
  return [
    { id: POPULAR_SECTION_ID, label: POPULAR_LABEL, items: picks },
    ...rest,
  ];
}
