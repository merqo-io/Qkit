"use client";

import { ConfirmDialog, formatMoney } from "@merqo/ui";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@merqo/ui/primitives";

import { ItemCustomizer } from "@/components/order/item-customizer";
import { cartTotal } from "@/lib/cart";
import { useCart } from "@/hooks/use-cart";
import { remainingFor, type Remaining } from "@/lib/stock";
import { count, itemHasChoices, orderHasPricing } from "@/lib/utils";
import { placeOrderSchema, type PlaceOrderInput } from "@/lib/schemas";
import { getWalkupMenu } from "./walkup-menu-actions";
import { setItemAvailability } from "./item-availability-actions";
import { writeLastBoardBooth } from "./last-board-booth";
import { placeWalkupOrder, type WalkupPayment } from "./walkup-actions";
import { useWalkupDiscount } from "./use-walkup-discount";
import { WalkupPayStep } from "./walkup-pay-step";
import { WalkupMenuSection } from "./walkup-menu-grid";
import { WalkupOrderSummary } from "./walkup-order-summary";
import type { MenuCategory, MenuItem, SelectedOption } from "@/lib/types";

interface Booth {
  id: string;
  name: string;
  // An event booth, where staff key in every order: the dialog stays open
  // for the next customer instead of closing after each one.
  walkup_default?: boolean;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Active booths only. The caller (RealtimeOrderBoard) filters is_active
  // before offering this; a paused booth isn't a walk-up target.
  booths: Booth[];
  initialBoothId?: string;
  // The number staff will see on the ticket for an order just placed. The
  // board owns the day's numbering (daily reset shows #002 for permanent
  // number 0847); without this the dialog can only show the permanent one.
  displayNumber?: (boothId: string, orderNumber: string) => string;
  // Bracket each placement, so the board can tell its own walk-up's realtime
  // echo from a new order and skip the new-order alert for it. onPlaced gets
  // the permanent number, or null when the order was not placed.
  onPlacing?: () => void;
  onPlaced?: (boothId: string, orderNumber: string | null) => void;
}

// Named beside the Add order button only when there is a choice, so a wrong
// default booth gets noticed before the order lands on it.
function pickedBoothName(booths: Booth[], boothId: string) {
  if (booths.length < 2) return undefined;
  return booths.find((b) => b.id === boothId)?.name;
}

const permanentNumber = (_boothId: string, orderNumber: string) => orderNumber;

// An order this dialog has placed and not yet been paid for. orderNumber is
// the number as shown on the ticket, not the permanent one.
interface PayStep extends WalkupPayment {
  orderNumber: string;
}

// Holds a close back behind a confirm while there is something to lose: a cart
// that is not yet an order. Once placed (the payment step) closing loses nothing.
// While the order is being sent nothing closes: it may already be placed, so
// the confirm could not say otherwise, and a late answer would land on the next
// cart.
function useCloseGuard(
  onOpenChange: (open: boolean) => void,
  hasItems: boolean,
  placed: boolean,
  sending: boolean,
) {
  const [confirming, setConfirming] = useState(false);
  const unsaved = hasItems && !placed;
  return {
    holdOpen: unsaved || sending,
    confirming,
    setConfirming,
    request(next: boolean) {
      if (!next && sending) return;
      if (!next && unsaved) setConfirming(true);
      else onOpenChange(next);
    },
    discard() {
      setConfirming(false);
      onOpenChange(false);
    },
  };
}

interface Attempt {
  cart: ReturnType<typeof useCart>["cart"];
  key: string;
}

// The key of the last send while the cart is the same, else a new one. Every
// cart change makes a new Map, so the Map tells a retry from a different order.
function attemptFor(last: Attempt | null, cart: Attempt["cart"]): Attempt {
  return last?.cart === cart ? last : { cart, key: crypto.randomUUID() };
}

// Tells staff what the send came to. False means there is no live order: the
// one an earlier send placed has since been cancelled.
function announceResult(
  shown: string,
  res: { replayed?: boolean; cancelled?: boolean },
): boolean {
  if (res.cancelled) {
    toast.error(
      `Order #${shown} was cancelled. Add it again to place a new order.`,
    );
    return false;
  }
  toast.success(
    res.replayed
      ? `Order #${shown} was already placed. Later changes to the name or discount were not applied.`
      : `Order #${shown} added to the board`,
  );
  return true;
}

/**
 * Staff-entered order for a customer at the counter. Same menu/cart/pricing
 * rules as the customer's own ordering flow (place_walkup_order re-derives
 * every price server-side, migration 0061), deliberately NOT the same
 * payment UI: PayPanel is written in the customer's own voice ("waiting for
 * the stall to confirm") and polls for a claim the staff themselves would be
 * making, which reads wrong from this side.
 *
 * Two steps at a booth that takes payment. The order is placed first, unpaid,
 * and only then does the dialog turn into WalkupPayStep: the amount and a link
 * to paykit's counter view. Placing first is what makes the transaction
 * possible at all (paykit keys it on the order's id), and it means closing the
 * dialog half-way loses nothing: the ticket is on the board with its own
 * "Review payment" link. A booth with no payment set up never sees the second step, or any
 * payment control.
 *
 * Once an order is done (placed, and paid or left for later) the dialog
 * closes, except at an event booth (walkup_default), where it clears for the
 * next customer: there the dialog is the till, and reopening it per order is
 * a wasted tap in a queue.
 *
 * A stray tap must not lose a cart: with items in it, outside taps are
 * ignored and every other way of closing asks first.
 *
 * Split-pane layout (menu left, order summary right) rather than a single
 * scrolling column: a staff member building a multi-item order needs to see
 * what's already in the cart and hit submit without scrolling past the whole
 * menu first. Panes stack on narrow screens, where there's no room for two
 * columns anyway.
 */
export function WalkupOrderDialog({
  open,
  onOpenChange,
  booths,
  initialBoothId,
  displayNumber = permanentNumber,
  onPlacing,
  onPlaced,
}: Props) {
  const [boothId, setBoothId] = useState(initialBoothId ?? booths[0]?.id ?? "");
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [remaining, setRemaining] = useState<Remaining>({});
  const [expectsPayment, setExpectsPayment] = useState(false);
  const [payStep, setPayStep] = useState<PayStep | null>(null);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [stockPendingId, setStockPendingId] = useState<string | null>(null);
  const stockPending = useRef(false);
  const {
    cart,
    setCart,
    entries: cartEntries,
    items: cartItems,
    add: addLine,
    increment: incrementLine,
    decrement,
  } = useCart();
  const subtotal = cartTotal(cartItems);
  const discount = useWalkupDiscount(boothId, subtotal, cartItems);
  const hasItems = cartItems.length > 0;
  const [submitting, setSubmitting] = useState(false);
  const closeGuard = useCloseGuard(
    onOpenChange,
    hasItems,
    payStep !== null,
    submitting,
  );
  const [customizing, setCustomizing] = useState<MenuItem | null>(null);
  const [customerName, setCustomerName] = useState("");
  const attempt = useRef<Attempt | null>(null);
  // Numbers each menu request, so a slow answer for an earlier booth, opening
  // or customer is dropped instead of overwriting the current one.
  const menuRequest = useRef(0);

  // Fresh state each time the dialog opens. A leftover cart/booth from the
  // last walk-up order has no business surviving into the next one.
  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the form resets when the dialog opens
    setBoothId(initialBoothId ?? booths[0]?.id ?? "");
    setCart(new Map());
    setCustomerName("");
    discount.reset();
    setPayStep(null);
    closeGuard.setConfirming(false);
    attempt.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the open transition resets the dialog
  }, [open]);

  useEffect(() => {
    if (!open || !boothId) return;
    let active = true;
    menuRequest.current += 1;
    const request = menuRequest.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the loading flag is set before the async menu fetch
    setLoadingMenu(true);
    setCart(new Map());

    void getWalkupMenu(boothId)
      .then((res) => {
        if (!active || menuRequest.current !== request) return;
        setMenuItems(res?.menuItems ?? []);
        setCategories(res?.categories ?? []);
        setRemaining(res?.remaining ?? {});
        setExpectsPayment(res?.expectsPayment ?? false);
      })
      .catch(() => {
        if (!active || menuRequest.current !== request) return;
        setMenuItems([]);
        setCategories([]);
        setRemaining({});
        setExpectsPayment(false);
        toast.error("Could not load the menu. Close and reopen to try again.");
      })
      .finally(() => {
        if (active) setLoadingMenu(false);
      });
    return () => {
      active = false;
    };
  }, [open, boothId, setCart]);

  function qtyInCartFor(menuItemId: string): number {
    let n = 0;
    for (const it of cart.values())
      if (it.menuItemId === menuItemId) n += it.quantity;
    return n;
  }

  function blockedByStock(menuItemId: string): boolean {
    const left = remainingFor(remaining, menuItemId);
    if (left === null) return false;
    if (qtyInCartFor(menuItemId) >= left) {
      toast.error(left <= 0 ? "Sold out" : `Only ${left} left`);
      return true;
    }
    return false;
  }

  function addConfigured(item: MenuItem, options: SelectedOption[]) {
    if (blockedByStock(item.id)) return;
    addLine(item, options);
  }

  function increment(key: string) {
    const entry = cart.get(key);
    if (entry && blockedByStock(entry.menuItemId)) return;
    incrementLine(key);
  }

  function onAddClick(item: MenuItem) {
    if (itemHasChoices(item)) {
      setCustomizing(item);
    } else {
      addConfigured(item, []);
    }
  }

  // Manage stock mode: flips the item on the server, then mirrors it locally
  // and drops it from the order so staff don't submit a line the RPC rejects.
  async function toggleSoldOut(item: MenuItem) {
    if (stockPending.current) return;
    stockPending.current = true;
    setStockPendingId(item.id);
    const available = !item.available;
    try {
      const res = await setItemAvailability(boothId, item.id, available);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
    } catch {
      toast.error("Could not update stock. Try again.");
      return;
    } finally {
      stockPending.current = false;
      setStockPendingId(null);
    }
    setMenuItems((prev) =>
      prev.map((m) => (m.id === item.id ? { ...m, available } : m)),
    );
    if (!available) {
      setCart((prev) => {
        const kept = [...prev].filter(
          ([, line]) => line.menuItemId !== item.id,
        );
        // The same Map when nothing was removed, so the order keeps its key.
        return kept.length === prev.size ? prev : new Map(kept);
      });
    }
  }

  const staysOpen =
    booths.find((b) => b.id === boothId)?.walkup_default === true;

  // Clears the dialog for the next customer and re-reads stock behind it, with
  // no loading state: the menu on screen is still right, only the "N left"
  // counts may have moved. A failed refresh is left alone; place_walkup_order
  // checks stock again whatever the screen says.
  function nextCustomer() {
    setCart(new Map());
    setCustomerName("");
    discount.reset();
    setPayStep(null);
    menuRequest.current += 1;
    const request = menuRequest.current;

    void getWalkupMenu(boothId)
      .then((res) => {
        if (!res || menuRequest.current !== request) return;
        setMenuItems(res.menuItems);
        setCategories(res.categories);
        setRemaining(res.remaining);
        setExpectsPayment(res.expectsPayment);
      })
      .catch(() => {});
  }

  function finishOrder() {
    closeGuard.setConfirming(false);
    if (staysOpen) nextCustomer();
    else onOpenChange(false);
  }

  const total = subtotal - discount.discountCents;
  const itemCount = cartItems.reduce((n, it) => n + it.quantity, 0);
  const cartPriced = orderHasPricing(cartItems);

  let submitLabel: string;
  if (submitting) submitLabel = "Placing order…";
  else if (!hasItems) submitLabel = "Add items to order";
  else if (cartPriced)
    submitLabel = `Add order · ${count(itemCount, "item")} · ${formatMoney(total)}`;
  else submitLabel = `Add order · ${count(itemCount, "item")}`;

  async function onSubmit() {
    if (cartItems.length === 0) {
      toast.error("Add at least one item");
      return;
    }
    const input: PlaceOrderInput = {
      customerName: customerName.trim() || "Walk-up",
      items: cartItems,
      discountCode: discount.input.trim() || undefined,
    };
    const parsed = placeOrderSchema.safeParse(input);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check the order details");
      return;
    }
    setSubmitting(true);
    let placedNumber: string | null = null;
    try {
      onPlacing?.();
      attempt.current = attemptFor(attempt.current, cart);
      const res = await placeWalkupOrder(
        boothId,
        parsed.data,
        false,
        attempt.current.key,
      );
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      const shown = displayNumber(boothId, res.orderNumber);
      attempt.current = null;
      // The cart stays, and with the key dropped the next send is a new order.
      if (!announceResult(shown, res)) return;
      placedNumber = res.orderNumber;
      writeLastBoardBooth(boothId);
      if (res.payment && res.payment.amountCents > 0)
        setPayStep({ ...res.payment, orderNumber: shown });
      else finishOrder();
    } catch {
      toast.error(
        "Could not confirm the order. Check the board before trying again.",
      );
    } finally {
      setSubmitting(false);
      onPlaced?.(boothId, placedNumber);
    }
  }

  const multiBooth = booths.length > 1;

  return (
    <Dialog open={open} onOpenChange={closeGuard.request}>
      <DialogContent
        showCloseButton
        onInteractOutside={(e) => {
          if (closeGuard.holdOpen) e.preventDefault();
        }}
        className="flex max-h-[90dvh] w-full max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl xl:max-w-[min(80rem,calc(100vw-2rem))] 2xl:max-w-[min(95vw,110rem)] md:h-[640px] md:max-h-[85vh]"
      >
        <DialogHeader className="border-b border-border px-6 py-4">
          <DialogTitle>
            {payStep
              ? `Collect payment for order #${payStep.orderNumber}`
              : "New walk-up order"}
          </DialogTitle>
          <DialogDescription>
            {payStep
              ? "The order is on the board. Turn this screen to your customer."
              : "For a customer ordering at the counter, with the same menu and pricing as an online order."}
          </DialogDescription>
        </DialogHeader>

        {payStep && (
          <WalkupPayStep
            amountCents={payStep.amountCents}
            transactionId={payStep.transactionId}
            onDone={finishOrder}
          />
        )}

        {!payStep && (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
            {/* Menu pane */}
            <div className="shrink-0 space-y-4 px-6 pb-6 md:flex-1 md:shrink md:overflow-y-auto">
              <WalkupMenuSection
                boothCount={booths.length}
                loading={loadingMenu}
                menuItems={menuItems}
                categories={categories}
                cart={cart}
                remaining={remaining}
                onDecrement={decrement}
                onAddClick={onAddClick}
                onToggleSoldOut={toggleSoldOut}
                stockPendingId={stockPendingId}
                boothSelect={
                  multiBooth ? (
                    <Select value={boothId} onValueChange={setBoothId}>
                      <Label htmlFor="walkup-booth" className="sr-only">
                        Booth
                      </Label>
                      <SelectTrigger
                        id="walkup-booth"
                        aria-label="Booth"
                        className="h-10 w-full rounded-xl sm:w-64"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {booths.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : undefined
                }
              />
            </div>

            {/* Sticky within its own column on md+, so a staff member never
              has to scroll past the whole menu to see the order or submit. */}
            <WalkupOrderSummary
              entries={cartEntries}
              itemCount={itemCount}
              subtotal={subtotal}
              discountCents={discount.discountCents}
              discountLabel={discount.label}
              total={total}
              priced={cartPriced}
              discountCode={discount.input}
              onDiscountCodeChange={discount.onInputChange}
              onApplyDiscount={discount.apply}
              applyingDiscount={discount.applying}
              discountError={discount.error}
              customerName={customerName}
              onCustomerNameChange={setCustomerName}
              expectsPayment={expectsPayment}
              submitLabel={submitLabel}
              boothName={pickedBoothName(booths, boothId)}
              submitDisabled={submitting || !hasItems}
              onDecrement={decrement}
              onIncrement={increment}
              onSubmit={onSubmit}
              onCancel={() => closeGuard.request(false)}
              cancelDisabled={submitting}
            />
          </div>
        )}

        <ItemCustomizer
          item={customizing}
          onClose={() => setCustomizing(null)}
          onAdd={addConfigured}
        />
        <ConfirmDialog
          open={closeGuard.confirming}
          onOpenChange={closeGuard.setConfirming}
          title="Discard this order?"
          description="The items in it have not been placed and will be cleared."
          confirmLabel="Discard order"
          onConfirm={closeGuard.discard}
        />
      </DialogContent>
    </Dialog>
  );
}
