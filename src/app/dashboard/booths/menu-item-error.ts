import type { z } from "zod";

const ITEM_FIELD_PROBLEMS: Record<string, string> = {
  description: "shorten the description to 500 characters",
  price_cents: "enter a valid price",
  cost_cents: "enter a valid cost",
  image_url: "add the photo again",
  option_groups: "check the customization groups",
  stock: "enter a valid stock number",
  minOrderQty: "check the minimum order quantity",
};

/** Names the first invalid item by its position and what to fix on it. */
export function menuItemError(
  items: unknown,
  issue: z.core.$ZodIssue | undefined,
) {
  const [index, field] = issue?.path ?? [];
  if (typeof index !== "number" || !Array.isArray(items))
    return "Invalid menu items";
  const name = (items[index] as { name?: unknown } | null)?.name;
  const hasName = typeof name === "string" && name.length > 0;
  let problem = ITEM_FIELD_PROBLEMS[String(field)] ?? "check this item";
  if (field === "name")
    problem = hasName ? "shorten the name to 100 characters" : "add a name";
  const label =
    hasName && field !== "name"
      ? `Item ${index + 1} (${name})`
      : `Item ${index + 1}`;
  return `${label}: ${problem}`;
}
