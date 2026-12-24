import type { MenuCategory } from "@/lib/types";

/**
 * The editor's grouping once a menu has sections: each section in order, then
 * the items with no (or a dangling) section. `i` is the index in the stored
 * array. Shared with the invalid-item message so both count rows the same way.
 */
export function groupForDisplay<T extends { category?: string | null }>(
  items: T[],
  categories: MenuCategory[],
) {
  const known = new Set(categories.map((c) => c.id));
  const indexed = items.map((it, i) => ({ it, i }));
  const named = categories.map((c) => ({
    id: c.id,
    label: c.label,
    entries: indexed.filter(({ it }) => it.category === c.id),
  }));
  const restEntries = indexed.filter(
    ({ it }) => !it.category || !known.has(it.category),
  );
  return { named, restEntries };
}
