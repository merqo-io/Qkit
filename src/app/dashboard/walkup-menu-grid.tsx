"use client";

import { Money } from "@merqo/ui";
import { Minus, Search } from "lucide-react";
import { useId, useState } from "react";
import { Button, Input } from "@merqo/ui/primitives";

import { cartKey } from "@/lib/cart";
import type { useCart } from "@/hooks/use-cart";
import { remainingFor, type Remaining } from "@/lib/stock";
import { groupByCategory, type MenuSection } from "@/lib/menu-sections";
import { itemHasChoices } from "@/lib/utils";
import type { MenuCategory, MenuItem } from "@/lib/types";

const SEARCH_THRESHOLD = 12;

function MenuMessage({ children }: { children: string }) {
  return (
    <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>
  );
}

function cardLabel(
  item: MenuItem,
  soldOut: boolean,
  countSoldOut: boolean,
  stockMode: boolean,
) {
  if (stockMode) {
    if (!item.available) return `${item.name}: back in stock`;
    if (countSoldOut) return `${item.name}: sold out (0 left)`;
    return `${item.name}: mark sold out`;
  }
  return soldOut ? `${item.name} (sold out)` : item.name;
}

function cardTone(soldOut: boolean, stockMode: boolean, qty: number) {
  if (stockMode) return "border-dashed border-amber-500/60 bg-amber-500/[0.06]";
  if (soldOut) return "border-border bg-muted/40";
  if (qty > 0) return "border-primary/40 bg-primary/[0.04]";
  return "border-border";
}

function stockHint(available: boolean, countSoldOut: boolean) {
  if (!available) return "Tap to restock";
  return countSoldOut ? "Sold out (0 left)" : "Tap to mark sold out";
}

function CardStatus({
  soldOut,
  left,
  stockMode,
  available,
  countSoldOut,
}: {
  soldOut: boolean;
  left: number | null;
  stockMode: boolean;
  available: boolean;
  countSoldOut: boolean;
}) {
  return (
    <span
      className={
        soldOut
          ? "text-xs font-medium text-destructive"
          : "text-xs text-muted-foreground"
      }
    >
      {soldOut && "Sold out"}
      {!soldOut && left !== null && `${left} left`}
      {stockMode && (
        <span className="block text-amber-700 dark:text-amber-400">
          {stockHint(available, countSoldOut)}
        </span>
      )}
    </span>
  );
}

function CardQuantity({
  item,
  qty,
  onDecrement,
}: {
  item: MenuItem;
  qty: number;
  onDecrement: (() => void) | null;
}) {
  return (
    <>
      <span
        data-testid={`qty-${item.id}`}
        className="pointer-events-none absolute top-2 right-2 flex min-w-6 items-center justify-center rounded-full bg-primary px-1.5 font-mono text-xs font-bold text-primary-foreground"
      >
        {qty}
      </span>
      {onDecrement && (
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="absolute right-2 bottom-2 size-8 rounded-lg bg-background pointer-coarse:size-11"
          onClick={onDecrement}
          aria-label={`Remove one ${item.name}`}
        >
          <Minus className="size-3.5" />
        </Button>
      )}
    </>
  );
}

function MenuItemCard({
  item,
  qty,
  left,
  stockMode,
  busy,
  onDecrement,
  onTap,
}: {
  item: MenuItem;
  qty: number;
  left: number | null;
  stockMode: boolean;
  busy: boolean;
  onDecrement: (() => void) | null;
  onTap: () => void;
}) {
  const countSoldOut = item.available && left !== null && left <= 0;
  const soldOut = !item.available || countSoldOut;
  const disabled = stockMode ? countSoldOut || busy : soldOut;
  return (
    <div className="relative">
      <button
        type="button"
        aria-label={cardLabel(item, soldOut, countSoldOut, stockMode)}
        aria-busy={busy || undefined}
        disabled={disabled}
        onClick={onTap}
        className={`flex min-h-20 w-full flex-col justify-between gap-1 rounded-xl border p-3 text-left transition-colors pointer-coarse:min-h-24 ${cardTone(soldOut, stockMode, qty)} ${
          disabled ? "cursor-not-allowed opacity-60" : "active:bg-accent"
        }`}
      >
        <span className="block min-w-0 pr-7">
          <span className="block truncate text-sm font-medium">
            {item.name}
          </span>
          {item.price_cents !== null && item.price_cents !== undefined && (
            <span className="block font-mono text-xs text-muted-foreground">
              <Money cents={item.price_cents} />
            </span>
          )}
        </span>
        <CardStatus
          soldOut={soldOut}
          left={left}
          stockMode={stockMode}
          available={item.available}
          countSoldOut={countSoldOut}
        />
      </button>
      {!stockMode && qty > 0 && (
        <CardQuantity item={item} qty={qty} onDecrement={onDecrement} />
      )}
    </div>
  );
}

function SectionChips({
  sections,
  onJump,
}: {
  sections: MenuSection[];
  onJump: (id: string) => void;
}) {
  return (
    <div
      className="flex gap-2 overflow-x-auto"
      role="group"
      aria-label="Menu sections"
    >
      {sections.map((s) => (
        <Button
          key={s.id}
          type="button"
          size="sm"
          variant="outline"
          className="h-8 shrink-0 rounded-full px-3 pointer-coarse:h-11 pointer-coarse:px-4"
          onClick={() => onJump(s.id)}
        >
          {s.label}
        </Button>
      ))}
    </div>
  );
}

interface Props {
  boothCount: number;
  loading: boolean;
  menuItems: MenuItem[];
  categories?: MenuCategory[];
  cart: ReturnType<typeof useCart>["cart"];
  remaining: Remaining;
  onDecrement: (key: string) => void;
  onAddClick: (item: MenuItem) => void;
  onToggleSoldOut: (item: MenuItem) => void;
  stockPendingId?: string | null;
}

function quantityFor(
  cart: Props["cart"],
  item: MenuItem,
  hasOptions: boolean,
): number {
  if (!hasOptions) return cart.get(cartKey(item.id))?.quantity ?? 0;
  let n = 0;
  for (const line of cart.values()) {
    if (line.menuItemId === item.id) n += line.quantity;
  }
  return n;
}

/** The menu pane's body: the empty and loading messages, or the item cards
 * grouped into sections with a chip row, search and the stock-management mode. */
export function WalkupMenuSection({
  boothCount,
  loading,
  menuItems,
  categories = [],
  cart,
  remaining,
  onDecrement,
  onAddClick,
  onToggleSoldOut,
  stockPendingId = null,
}: Props) {
  const [stockMode, setStockMode] = useState(false);
  const [query, setQuery] = useState("");
  const headingPrefix = useId();

  if (boothCount === 0) {
    return (
      <MenuMessage>
        No open booths to take a walk-up order for. Turn one on first.
      </MenuMessage>
    );
  }
  if (loading) return <MenuMessage>Loading menu…</MenuMessage>;
  if (menuItems.length === 0) {
    return <MenuMessage>This booth has no menu items yet.</MenuMessage>;
  }

  const searchable = menuItems.length > SEARCH_THRESHOLD;
  const needle = searchable ? query.trim().toLowerCase() : "";
  const matching = needle
    ? menuItems.filter((it) => it.name.toLowerCase().includes(needle))
    : menuItems;
  const allSections = groupByCategory(menuItems, categories);
  const multiSection = allSections.length > 1;
  const sections = groupByCategory(matching, categories);
  const headingId = (id: string) => `${headingPrefix}-${id}`;
  const jumpTo = (id: string) =>
    document
      .getElementById(headingId(id))
      ?.scrollIntoView({ block: "start", behavior: "smooth" });

  return (
    <div className="space-y-3">
      <div className="sticky top-0 z-10 -mx-6 space-y-2 border-b border-border bg-background px-6 py-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Items
          </p>
          <Button
            type="button"
            size="sm"
            variant={stockMode ? "default" : "outline"}
            aria-pressed={stockMode}
            className="h-8 rounded-full px-3 pointer-coarse:h-11 pointer-coarse:px-4"
            onClick={() => setStockMode((on) => !on)}
          >
            Manage stock
          </Button>
        </div>
        {stockMode && (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            Tap an item to mark it sold out or back in stock.
          </p>
        )}
        {searchable && (
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search items"
              aria-label="Search items"
              className="h-10 rounded-xl pl-9 pointer-coarse:h-11"
            />
          </div>
        )}
        {multiSection && sections.length > 1 && (
          <SectionChips sections={sections} onJump={jumpTo} />
        )}
      </div>

      {sections.length === 0 && <MenuMessage>No items match.</MenuMessage>}
      {sections.map((section) => (
        <section key={section.id} aria-label={section.label}>
          {multiSection && (
            <h3
              id={headingId(section.id)}
              className="mb-2 scroll-mt-40 text-sm font-semibold pointer-coarse:scroll-mt-52"
            >
              {section.label}
            </h3>
          )}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-2">
            {section.items.map((item) => {
              const hasOptions = itemHasChoices(item);
              const plainKey = cartKey(item.id);
              const qty = quantityFor(cart, item, hasOptions);
              return (
                <MenuItemCard
                  key={item.id}
                  item={item}
                  qty={qty}
                  left={remainingFor(remaining, item.id)}
                  stockMode={stockMode}
                  busy={stockPendingId === item.id}
                  onDecrement={hasOptions ? null : () => onDecrement(plainKey)}
                  onTap={() =>
                    stockMode ? onToggleSoldOut(item) : onAddClick(item)
                  }
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
