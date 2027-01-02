"use client";

import { cn } from "@merqo/ui/primitives";
import { useState, type MouseEvent, memo, useMemo } from "react";
import type { CardTheme } from "@/lib/card-theme";
import { parseOrderItems } from "@/lib/schemas";
import { orderHasPricing } from "@/lib/utils";

import { MOVE_BACK, isTerminal } from "@/lib/orders";
import type { OptionCodes } from "@/lib/ticket";
import type { BoardOrder, OrderStatus } from "@/lib/types";
import { TicketActions, TicketItems } from "./order-card-parts";
import { CheckPaymentDialog } from "./check-payment-dialog";
import { AttentionBand, TicketFooter } from "./order-card-footer";
import { CancelOrderDialog } from "./order-card-cancel-dialog";
import { NoShowDialog } from "./order-card-no-show-dialog";
import { TicketHeading } from "./order-card-heading";
import { useCanCheckIn } from "./check-in-booths";
import { useAutoClearCountdown } from "./use-auto-clear-countdown";
import { useOrderCardActions } from "./use-order-card-actions";
import { useOrderCardTiming } from "./use-order-card-timing";

// Themes are skins: the markup and flow are shared, and the Ticket and Receipt
// shapes are drawn by the data-card-theme rules in globals.css. Clean keeps its
// own border and radius here; the others draw their edge with a drop-shadow
// outline so a notch or zigzag cut leaves no border line across it.
export type OrderCardTheme = CardTheme;

export const ROOT_CLASS: Record<OrderCardTheme, string> = {
  clean:
    "overflow-hidden rounded-xl border border-border bg-card text-card-foreground",
  ticket: "text-card-foreground",
  receipt: "font-mono text-card-foreground",
};

/** A tap that landed on a control inside the ticket, which handles it itself. */
function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest("button, a, input, label, [role='menuitem']") !== null
  );
}

function ticketSelectClass(selectable: boolean, selected: boolean) {
  if (!selectable) return undefined;
  return selected ? "cursor-pointer ring-2 ring-primary" : "cursor-pointer";
}

// While tickets are being ticked, the whole ticket is the target, not the
// 16px box. Taps on its own buttons and links still do their job.
function ticketTapHandler(
  selectable: boolean,
  onToggleSelect: ((orderId: string) => void) | undefined,
  orderId: string,
) {
  if (!selectable || !onToggleSelect) return undefined;
  return (event: MouseEvent<HTMLElement>) => {
    if (isInteractiveTarget(event.target)) return;
    onToggleSelect(orderId);
  };
}

// No cancel once payment is confirmed. There is no refund rail, so a paid
// order can only be refunded off-platform, and the server action rejects the
// cancel too.
function cancelAllowed(order: BoardOrder, closed: boolean, payStatus: string) {
  return payStatus !== "confirmed" && order.status !== "cancelled" && !closed;
}

// The server refuses a no-show once payment is in play, so the menu does not
// offer it then.
function noShowAllowed(status: OrderStatus, payStatus: string) {
  return payStatus === "not_required" && status === "ready";
}

// printkit sends a label once per order, so sending only works when the first
// try failed or never happened. "not_required" is also what an order that was
// never sent reads as, so it is offered only where a label is due.
function printMenuLabel({
  order,
  status,
  payStatus,
  printsLabels,
}: {
  order: BoardOrder;
  status: OrderStatus;
  payStatus: string;
  printsLabels: boolean;
}): string | null {
  const printStatus = order.print_status;
  if (
    printStatus === null ||
    printStatus === undefined ||
    printStatus === "failed"
  )
    return "Reprint label";
  const started = status === "preparing" || status === "ready";
  const settled = payStatus === "confirmed" || payStatus === "not_required";
  const due = printsLabels && !order.is_test && started && settled;
  return printStatus === "not_required" && due ? "Print label" : null;
}

function cardMenu({
  order,
  status,
  payStatus,
  bumped,
  printsLabels,
  actions,
  openNoShow,
  openCancel,
  canCheckIn,
}: {
  order: BoardOrder;
  status: OrderStatus;
  payStatus: string;
  bumped: boolean;
  printsLabels: boolean;
  actions: {
    checkIn: () => void;
    moveBack: () => void;
    reprint: () => void;
    bump: () => void;
  };
  // The booth confirms arrival by a counter scan, which staff may stand in for.
  canCheckIn: boolean;
  openNoShow: () => void;
  openCancel: () => void;
}) {
  const closed = isTerminal(status);
  const printLabel = printMenuLabel({ order, status, payStatus, printsLabels });
  // An unverified payment shows "Check payment" instead: it must not start.
  const checkInAllowed =
    canCheckIn &&
    status === "pending" &&
    (payStatus === "confirmed" || payStatus === "not_required");
  return {
    printLabel: printLabel ?? undefined,
    onCheckIn: checkInAllowed ? actions.checkIn : undefined,
    onMoveBack: !closed && MOVE_BACK[status] ? actions.moveBack : undefined,
    onReprint: printLabel ? actions.reprint : undefined,
    onBump: !closed && !bumped ? actions.bump : undefined,
    onNoShow: noShowAllowed(status, payStatus) ? openNoShow : undefined,
    onCancel: cancelAllowed(order, closed, payStatus) ? openCancel : undefined,
  };
}

function OrderCardInner({
  order,
  displayNumber,
  overtaken = false,
  optionCodes,
  boothName,
  boothColor,
  agingMin,
  overdueMin,
  showDate = false,
  readyAutoClearMs = null,
  selectable = false,
  selected = false,
  onToggleSelect,
  awaitingArrival = false,
  printsLabels = false,
  theme = "clean",
  onOwnAction,
}: {
  order: BoardOrder;
  // board_settings.daily_order_number_reset display number (see
  // displayOrderNumber in @/lib/orders) — falls back to the real, permanent
  // order_number when omitted (e.g. the completed-orders history list, which
  // deliberately never gets one; see its own README for why).
  displayNumber?: string;
  // A later order from the same booth is already ready or collected, so this
  // one may have been finished without anyone marking it (see
  // overtakenOrderIds in @/lib/orders).
  overtaken?: boolean;
  // The booth's own short codes for option choices (see buildOptionCodes in
  // @/lib/ticket). A choice with no code prints in full, so this is optional.
  optionCodes?: OptionCodes;
  boothName?: string;
  // The booth's dot colour, from the board's boothColors(), so it matches the
  // dot in the booth filter.
  boothColor?: string;
  // Vendor-configurable board_settings thresholds (see /dashboard/settings).
  // Fall through to orderAgeTone's own defaults when not supplied.
  agingMin?: number;
  overdueMin?: number;
  // board_settings.ready_auto_clear_min * 60_000, vendor-configurable — null
  // (the default) when the vendor hasn't turned auto-clear on, or when this
  // card is rendered somewhere that doesn't apply it (e.g. the completed-
  // orders history list). Drives the drain fill on the Complete button (see
  // useAutoClearCountdown); the actual sweep is server-side
  // (sweepReadyOrders) — this is display only, never authoritative.
  readyAutoClearMs?: number | null;
  // The history list's view of a ticket: a date and time stamp, each line's
  // price and the total. The live board shows none of that. Whoever is making
  // the order needs the number, the name and the drinks, and how long it has
  // waited is in the ticket's bottom corner.
  showDate?: boolean;
  // Board-level batch-mark-ready mode: when true, a selection checkbox
  // renders instead of nothing (the board only sets this for `preparing`
  // orders — the batch action's target status). Selection state/toggling
  // lives on the board (RealtimeOrderBoard), not here, so it survives
  // across every card's own independent re-renders.
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (orderId: string) => void;
  // The booth waits for the customer's "I'm here" tap
  // (requires_arrival_confirm), so a pending order is waiting on the
  // customer, not on staff: no Start button and no timer until they check in.
  awaitingArrival?: boolean;
  // This order's booth prints labels, so one that has none can be sent.
  printsLabels?: boolean;
  theme?: OrderCardTheme;
  // Lets the board re-read in case the live event for this change is lost.
  onOwnAction?: () => void;
}) {
  const {
    status,
    payStatus,
    bumped,
    updating,
    advanceStatus,
    moveBack,
    reprint,
    bump,
    checkIn,
    cancel,
    noShow,
  } = useOrderCardActions({ order, onOwnAction });
  const canCheckIn = useCanCheckIn(order.booth_id);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [noShowOpen, setNoShowOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);

  const { closed, ageMins, late, attention, waitingOnCustomer } =
    useOrderCardTiming({
      order,
      status,
      payStatus,
      awaitingArrival,
      overtaken,
      agingMin,
      overdueMin,
    });
  const items = useMemo(() => parseOrderItems(order.items), [order.items]);
  const priced = orderHasPricing(items);
  // What's actually printed on this ticket — the daily-reset display number
  // when supplied, else the real one.
  const number = displayNumber ?? order.order_number;
  const remainingAutoClearMs = useAutoClearCountdown(
    readyAutoClearMs,
    status,
    order.ready_at,
  );

  return (
    <div
      data-card-theme={theme}
      className={cn(
        "flex w-full flex-col",
        ROOT_CLASS[theme],
        ticketSelectClass(selectable, selected),
      )}
      onClick={ticketTapHandler(selectable, onToggleSelect, order.id)}
    >
      <div data-card-part="top" className="bg-card">
        {attention && (
          <AttentionBand
            attention={attention}
            onTap={attention.kind === "print_failed" ? reprint : undefined}
            disabled={updating}
          />
        )}

        <div className="px-4 pt-3.5">
          <TicketHeading
            order={order}
            number={number}
            closed={closed}
            bumped={bumped}
            boothName={boothName}
            boothColor={boothColor}
            selectable={selectable}
            selected={selected}
            onToggleSelect={onToggleSelect}
            menuDisabled={updating}
            menu={cardMenu({
              order,
              status,
              payStatus,
              bumped,
              printsLabels,
              actions: { checkIn, moveBack, reprint, bump },
              canCheckIn,
              openNoShow: () => setNoShowOpen(true),
              openCancel: () => setCancelOpen(true),
            })}
          />
          <TicketItems
            items={items}
            theme={theme}
            optionCodes={optionCodes}
            showPrices={showDate && priced}
            discountCode={order.discount_code}
            discountCents={order.discount_cents}
            discountLabel={order.discount_label}
          />
        </div>
      </div>

      <div data-card-part="bottom" className="mt-auto bg-card">
        <div data-card-divider className="mx-4 mt-3.5 border-t border-border" />

        <TicketActions
          order={order}
          status={status}
          payStatus={payStatus}
          updating={updating}
          awaitingArrival={awaitingArrival}
          remainingAutoClearMs={remainingAutoClearMs}
          showDate={showDate && priced}
          onAdvance={advanceStatus}
          onCheckPayment={() => setCheckOpen(true)}
        />

        <TicketFooter
          ageMins={ageMins}
          late={late}
          status={status}
          awaitingArrival={waitingOnCustomer}
        />
      </div>

      <CancelOrderDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        paymentClaimed={payStatus === "claimed"}
        onConfirm={cancel}
      />
      <NoShowDialog
        open={noShowOpen}
        onOpenChange={setNoShowOpen}
        number={number}
        paymentClaimed={payStatus === "claimed"}
        onConfirm={noShow}
      />
      <CheckPaymentDialog
        open={checkOpen}
        orderId={order.id}
        number={number}
        customerName={order.customer_name}
        willStart={status === "pending" && !awaitingArrival}
        onClose={() => setCheckOpen(false)}
        onDecided={onOwnAction}
      />
    </div>
  );
}

/**
 * A ticket re-renders when its own order or settings change, not each time the
 * board does. The board re-renders on every realtime event, every tick of a
 * selection and every toast, and on a busy day it holds dozens of tickets;
 * each of the board's props to a ticket is a primitive, a stable callback or
 * the order object the realtime hook replaces only when that order changes.
 */
export const OrderCard = memo(OrderCardInner);
