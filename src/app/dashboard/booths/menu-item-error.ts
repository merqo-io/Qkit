import type { z } from "zod";
import type { MenuCategory } from "@/lib/types";
import { groupForDisplay } from "./menu-display-order";

const ITEM_FIELD_PROBLEMS: Record<string, string> = {
  description: "shorten the description to 500 characters",
  price_cents: "enter a valid price",
  cost_cents: "enter a valid cost",
  image_url: "add the photo again",
  option_groups: "check the customization groups",
  stock: "enter a valid stock number",
  minOrderQty: "check the minimum order quantity",
};

// Where the failure is, so the editor, which knows the sections, can word it.
export type InvalidItem = { index: number; field: string };

export function findInvalidItem(
  issue: z.core.$ZodIssue | undefined,
): InvalidItem | undefined {
  const [index, field] = issue?.path ?? [];
  if (typeof index !== "number") return undefined;
  return { index, field: String(field) };
}

type NamedItem = { name?: unknown; category?: string | null };

/** The row as the editor numbers it: within its section once there are any. */
function rowLabel(
  items: NamedItem[],
  index: number,
  categories: MenuCategory[],
) {
  if (categories.length === 0) return `Item ${index + 1}`;
  const { named, restEntries } = groupForDisplay(items, categories);
  const groups = [...named, { label: "No section", entries: restEntries }];
  for (const { label, entries } of groups) {
    const position = entries.findIndex((entry) => entry.i === index);
    if (position !== -1)
      return `Item ${position + 1} in ${label.trim() || "an unnamed section"}`;
  }
  return `Item ${index + 1}`;
}

/** Names the invalid item by where it is shown and what to fix on it. */
export function menuItemError(
  items: unknown,
  invalid: InvalidItem | undefined,
  categories: MenuCategory[] = [],
) {
  if (!invalid || !Array.isArray(items)) return "Invalid menu items";
  const { index, field } = invalid;
  const name = (items[index] as NamedItem | undefined)?.name;
  const hasName = typeof name === "string" && name.length > 0;
  let problem = ITEM_FIELD_PROBLEMS[field] ?? "check this item";
  if (field === "name")
    problem = hasName ? "shorten the name to 100 characters" : "add a name";
  const row = rowLabel(items as NamedItem[], index, categories);
  const label = hasName && field !== "name" ? `${row} (${name})` : row;
  return `${label}: ${problem}`;
}
