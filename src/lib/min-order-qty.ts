import { MAX_LINE_QTY, type MenuItemFormInput } from "@/lib/schemas";

/** A minimum no order can satisfy would leave the item impossible to buy. */
export function validateMinOrderQty(
  items: Pick<MenuItemFormInput, "name" | "minOrderQty" | "stock">[],
  maxPerOrder: number | null,
): string | null {
  for (const it of items) {
    const min = it.minOrderQty;
    if (min === undefined) continue;
    const label = it.name || "An item";
    if (min > MAX_LINE_QTY)
      return `${label}: the minimum order cannot be more than ${MAX_LINE_QTY}`;
    if (typeof it.stock === "number" && min > it.stock)
      return `${label}: the minimum order is more than its sold-out limit`;
    if (maxPerOrder !== null && min > maxPerOrder)
      return `${label}: the minimum order is more than the ${maxPerOrder} items allowed per order`;
  }
  return null;
}
