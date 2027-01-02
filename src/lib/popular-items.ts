import { groupByCategory, type MenuSection } from "@/lib/menu-sections";
import {
  boothLimitExcludedIds,
  minUnreachable,
  type Availability,
} from "@/lib/availability";
import { remainingFor } from "@/lib/stock";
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

// The same reasons the menu card shows an item as sold out.
function orderable(
  item: MenuItem,
  limits: Availability,
  excluded: ReadonlySet<string>,
): boolean {
  return (
    item.available &&
    remainingFor(limits.remaining, item.id) !== 0 &&
    !minUnreachable(item, limits, excluded)
  );
}

/** The best sellers still on the menu, most sold first. A stable sort leaves
 * ties in the order shown. Empty unless menu and history are big enough. */
export function pickPopularIds(
  items: MenuItem[],
  categories: MenuCategory[],
  sales: PopularSales | null,
  limits: Availability,
): string[] {
  if (!sales || items.length < MIN_MENU_ITEMS || sales.orders < MIN_ORDERS)
    return [];
  const sold = (item: MenuItem) => sales.quantities.get(item.id) ?? 0;
  const excluded = boothLimitExcludedIds(items);
  const ranked = groupByCategory(items, categories)
    .flatMap((section) => section.items)
    .filter((item) => sold(item) > 0 && orderable(item, limits, excluded))
    .sort((a, b) => sold(b) - sold(a));
  if (ranked.length < POPULAR_COUNT) return [];
  return ranked.slice(0, POPULAR_COUNT).map((item) => item.id);
}

/** `sections` with the best sellers first, items staying in their own section.
 * A lone section keeps the "Menu" heading. A vendor's "Popular" stands as is. */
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
  const rest =
    sections.length === 1 ? [{ ...sections[0], label: "Menu" }] : sections;
  return [
    { id: POPULAR_SECTION_ID, label: POPULAR_LABEL, items: picks },
    ...rest,
  ];
}
