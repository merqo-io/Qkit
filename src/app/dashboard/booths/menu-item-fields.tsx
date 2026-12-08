"use client";

import { MoneyInput } from "@merqo/ui";
import { TouchInfoTooltip } from "./touch-info-tooltip";
import {
  Checkbox,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@merqo/ui/primitives";

import { ProLock } from "@/components/widgets/pro-lock";
import { MAX_LINE_QTY, type MenuItemFormInput } from "@/lib/schemas";
import type { MenuCategory } from "@/lib/types";

// Radix Select reserves "" for "no selection" — a real sentinel stands in
// for "no section" instead.
const NO_CATEGORY = "__none__";

function minOrderQtyError(
  item: MenuItemFormInput,
  maxItemsPerOrder: number | null,
): string | null {
  const min = item.minOrderQty;
  if (min === undefined) return null;
  if (min < 2) return "Use 2 or more, or leave blank.";
  if (min > MAX_LINE_QTY) return `Use ${MAX_LINE_QTY} or fewer.`;
  if (maxItemsPerOrder !== null && min > maxItemsPerOrder)
    return "More than the items allowed per order.";
  if (typeof item.stock === "number" && min > item.stock)
    return "More than the sold-out limit.";
  return null;
}

/**
 * Price/cost/sold-out limit/section as one compact row, each
 * field with a persistent label (not just a placeholder, which
 * disappears once filled) and its longer explanation behind a
 * tap-tooltip instead of a permanent caption line, so the row
 * doesn't grow with every item on a long menu. Section wraps
 * onto its own line below Sold-out limit on narrow screens,
 * and just doesn't render as a 4th column when the booth has
 * no sections yet.
 */
export function MenuItemPricingFields({
  item,
  index,
  categories,
  stockCaps,
  hasBoothLimit = false,
  maxItemsPerOrder = null,
  onPrice,
  onCost,
  onStock,
  onMinOrderQty = () => {},
  onCountsTowardLimit = () => {},
  onCategory,
}: {
  item: MenuItemFormInput;
  // The item's position in the list, used only to give each field a unique id.
  index: number;
  categories: MenuCategory[];
  // Whether the vendor's plan includes sold-out limits.
  stockCaps: boolean;
  // Whether the booth has a daily item limit; without one the tick is moot.
  hasBoothLimit?: boolean;
  // The booth's per-order item cap, which a minimum may not exceed.
  maxItemsPerOrder?: number | null;
  onPrice: (cents: number | undefined) => void;
  onCost: (cents: number | undefined) => void;
  // The raw text typed into the sold-out limit, parsed by the editor.
  onStock: (raw: string) => void;
  // The raw text typed into the minimum order quantity, parsed by the editor.
  onMinOrderQty?: (raw: string) => void;
  onCountsTowardLimit?: (counts: boolean) => void;
  onCategory: (category: string | null) => void;
}) {
  const minQtyError = minOrderQtyError(item, maxItemsPerOrder);
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-3 sm:flex sm:flex-wrap sm:items-end">
      <div className="min-w-0 space-y-1 sm:min-w-[8rem] sm:flex-1">
        <Label
          htmlFor={`menu-item-${index}-price`}
          className="text-xs font-medium text-muted-foreground"
        >
          Price
        </Label>
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
            $
          </span>
          <MoneyInput
            id={`menu-item-${index}-price`}
            placeholder="Optional"
            cents={item.price_cents}
            onCommit={onPrice}
            className="rounded-lg pl-7 pointer-coarse:h-11"
          />
        </div>
      </div>
      <div className="min-w-0 space-y-1 sm:min-w-[8rem] sm:flex-1">
        <div className="flex items-center gap-1">
          <Label
            htmlFor={`menu-item-${index}-cost`}
            className="text-xs font-medium text-muted-foreground"
          >
            Cost
          </Label>
          <TouchInfoTooltip
            content="Private, used only for your profit/margin stats, never shown to customers."
            ariaLabel="About cost"
            trigger="tap"
          />
        </div>
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
            $
          </span>
          <MoneyInput
            id={`menu-item-${index}-cost`}
            placeholder="Optional"
            cents={item.cost_cents}
            onCommit={onCost}
            className="rounded-lg pl-7 pointer-coarse:h-11"
          />
        </div>
      </div>
      {stockCaps ? (
        <div className="min-w-0 space-y-1 sm:min-w-[8rem] sm:flex-1">
          <div className="flex items-center gap-1">
            <Label
              htmlFor={`menu-item-${index}-stock`}
              className="text-xs font-medium text-muted-foreground"
            >
              Sold-out limit
            </Label>
            <TouchInfoTooltip
              content="Orders stop once this many are sold. Leave blank for unlimited."
              ariaLabel="About sold-out limit"
              trigger="tap"
            />
          </div>
          <Input
            id={`menu-item-${index}-stock`}
            inputMode="numeric"
            placeholder="Unlimited"
            value={
              item.stock === null || item.stock === undefined
                ? ""
                : String(item.stock)
            }
            onChange={(e) => onStock(e.target.value)}
            className="h-9 w-full rounded-lg pointer-coarse:h-11"
          />
        </div>
      ) : (
        <div className="flex min-w-0 items-center gap-2 sm:min-w-[8rem] sm:flex-1">
          <ProLock feature="stock_cap" label="Pro" />
          <span className="text-xs text-muted-foreground">Sold-out limit</span>
        </div>
      )}
      <div className="min-w-0 space-y-1 sm:min-w-[8rem] sm:flex-1">
        <div className="flex items-center gap-1">
          <Label
            htmlFor={`menu-item-${index}-min-qty`}
            className="text-xs font-medium text-muted-foreground"
          >
            Minimum per order
          </Label>
          <TouchInfoTooltip
            content="Customers must order at least this many of this item. Leave blank for no minimum."
            ariaLabel="About minimum per order"
            trigger="tap"
          />
        </div>
        <Input
          id={`menu-item-${index}-min-qty`}
          inputMode="numeric"
          placeholder="None"
          value={item.minOrderQty === undefined ? "" : String(item.minOrderQty)}
          onChange={(e) => onMinOrderQty(e.target.value)}
          aria-invalid={minQtyError !== null}
          className="h-9 w-full rounded-lg pointer-coarse:h-11"
        />
        {minQtyError && (
          <p className="text-xs text-destructive">{minQtyError}</p>
        )}
      </div>
      {categories.length > 0 && (
        <div className="col-span-2 min-w-0 space-y-1 sm:col-span-1 sm:min-w-[8rem] sm:flex-1">
          <Label
            htmlFor={`menu-item-${index}-section`}
            className="text-xs font-medium text-muted-foreground"
          >
            Section
          </Label>
          <Select
            value={item.category ?? NO_CATEGORY}
            onValueChange={(v) => onCategory(v === NO_CATEGORY ? null : v)}
          >
            <SelectTrigger
              id={`menu-item-${index}-section`}
              className="h-9 w-full rounded-lg pointer-coarse:h-11"
            >
              <SelectValue placeholder="No section" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_CATEGORY}>No section</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.label || "Untitled"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {stockCaps && hasBoothLimit && (
        <label
          htmlFor={`menu-item-${index}-counts`}
          className="col-span-2 flex min-h-11 basis-full cursor-pointer items-start gap-2 text-sm"
        >
          <Checkbox
            id={`menu-item-${index}-counts`}
            className="mt-0.5"
            checked={item.excludeFromBoothLimit !== true}
            onCheckedChange={(checked) => onCountsTowardLimit(checked === true)}
          />
          <span className="flex flex-col">
            <span className="font-medium">Counts toward booth limit</span>
            <span className="text-xs text-muted-foreground">
              Untick for items that should not use up the booth&apos;s daily
              limit.
            </span>
          </span>
        </label>
      )}
    </div>
  );
}
