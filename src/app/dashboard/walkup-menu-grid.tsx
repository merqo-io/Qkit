"use client";

import { Money } from "@merqo/ui";
import { Minus, Search } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Button, Input, cn } from "@merqo/ui/primitives";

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

function SectionRail({
  sections,
  activeId,
  onJump,
}: {
  sections: MenuSection[];
  activeId: string;
  onJump: (id: string) => void;
}) {
  return (
    <nav
      aria-label="Menu sections"
      className="sticky top-[calc(var(--walkup-bar-h,5rem)+0.75rem)] hidden w-28 shrink-0 flex-col gap-1 self-start md:flex"
    >
      {sections.map((s) => (
        <button
          key={s.id}
          type="button"
          aria-current={s.id === activeId ? "true" : undefined}
          onClick={() => onJump(s.id)}
          className={`min-h-9 rounded-lg px-2.5 py-1.5 text-left text-sm leading-tight transition-colors pointer-coarse:min-h-11 ${
            s.id === activeId
              ? "bg-accent font-medium text-accent-foreground"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          {s.label}
        </button>
      ))}
    </nav>
  );
}

/** Tracks which section heading sits at the top of the menu as the nearest
 * scroller moves. Scroll events do not bubble, so the capture listener works
 * for whichever element (dialog or pane) scrolls at the current breakpoint. */
function useActiveSection(
  ids: string[],
  headingId: (id: string) => string,
  barRef: RefObject<HTMLDivElement | null>,
  enabled: boolean,
) {
  const [activeId, setActiveId] = useState("");
  const key = ids.join("|");
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const barBottom = barRef.current?.getBoundingClientRect().bottom ?? 0;
      let current = ids[0] ?? "";
      for (const id of ids) {
        const top = document
          .getElementById(headingId(id))
          ?.getBoundingClientRect().top;
        if (top !== undefined && top <= barBottom + 16) current = id;
      }
      setActiveId(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    document.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("scroll", onScroll, true);
      if (frame) cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ids is covered by its joined key
  }, [key, enabled]);
  return [activeId || ids[0] || "", setActiveId] as const;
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
  boothSelect?: ReactNode;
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
 * grouped into sections with a side rail (chips below md), search and the
 * stock-management mode. */
export function WalkupMenuSection(props: Props) {
  const { boothCount, loading, menuItems, boothSelect } = props;
  let message: string | null = null;
  if (boothCount === 0) {
    message = "No open booths to take a walk-up order for. Turn one on first.";
  } else if (loading) message = "Loading menu…";
  else if (menuItems.length === 0) {
    message = "This booth has no menu items yet.";
  }
  if (message === null) return <MenuBody {...props} />;
  return (
    <div className="space-y-4">
      {boothSelect && <div className="pt-6">{boothSelect}</div>}
      <MenuMessage>{message}</MenuMessage>
    </div>
  );
}

function SectionHeading({
  id,
  label,
  count,
}: {
  id: string;
  label: string;
  count: number;
}) {
  return (
    <div className="mb-2.5 flex items-center gap-3">
      <h3
        id={id}
        className="scroll-mt-[calc(var(--walkup-bar-h,5rem)+0.75rem)] text-xs font-semibold tracking-wider text-muted-foreground uppercase"
      >
        {label}
      </h3>
      <span
        aria-hidden="true"
        className="font-mono text-xs text-muted-foreground/70"
      >
        {count}
      </span>
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
    </div>
  );
}

function MenuBody({
  menuItems,
  categories = [],
  cart,
  remaining,
  onDecrement,
  onAddClick,
  onToggleSoldOut,
  stockPendingId = null,
  boothSelect,
}: Props) {
  const [stockMode, setStockMode] = useState(false);
  const [query, setQuery] = useState("");
  const headingPrefix = useId();
  const barRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const searchable = menuItems.length > SEARCH_THRESHOLD;
  const needle = searchable ? query.trim().toLowerCase() : "";
  const matching = needle
    ? menuItems.filter((it) => it.name.toLowerCase().includes(needle))
    : menuItems;
  const allSections = groupByCategory(menuItems, categories);
  const multiSection = allSections.length > 1;
  const sections = groupByCategory(matching, categories);
  const showNav = multiSection && sections.length > 1;
  const headingId = (id: string) => `${headingPrefix}-${id}`;
  const [activeId, setActiveId] = useActiveSection(
    sections.map((s) => s.id),
    headingId,
    barRef,
    showNav,
  );
  const jumpTo = (id: string) => {
    setActiveId(id);
    document
      .getElementById(headingId(id))
      ?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  useEffect(() => {
    const bar = barRef.current;
    const wrap = wrapRef.current;
    if (!bar || !wrap || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      wrap.style.setProperty("--walkup-bar-h", `${bar.offsetHeight}px`);
    });
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={wrapRef} className="space-y-3">
      <div
        ref={barRef}
        className={cn(
          "sticky top-0 z-10 -mx-6 space-y-2 border-b border-border bg-background px-6 py-3",
          boothSelect && "pt-6",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          {boothSelect ?? (
            <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              Items
            </p>
          )}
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
        {showNav && (
          <div className="md:hidden">
            <SectionChips sections={sections} onJump={jumpTo} />
          </div>
        )}
      </div>

      {sections.length === 0 && <MenuMessage>No items match.</MenuMessage>}
      <div className={showNav ? "md:flex md:items-start md:gap-4" : undefined}>
        {showNav && (
          <SectionRail
            sections={sections}
            activeId={activeId}
            onJump={jumpTo}
          />
        )}
        <div className="@container min-w-0 flex-1 space-y-5">
          {sections.map((section) => (
            <section key={section.id} aria-label={section.label}>
              {multiSection && (
                <SectionHeading
                  id={headingId(section.id)}
                  label={section.label}
                  count={section.items.length}
                />
              )}
              <div className="grid grid-cols-2 gap-2.5 @[26rem]:grid-cols-3 @[34rem]:grid-cols-4 @[43rem]:grid-cols-5 @[51.5rem]:grid-cols-6 @[60rem]:grid-cols-7 @[69rem]:grid-cols-8">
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
                      onDecrement={
                        hasOptions ? null : () => onDecrement(plainKey)
                      }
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
      </div>
    </div>
  );
}
