"use client";

import { Money, Timestamp, formatMoney } from "@merqo/ui";
import { useState } from "react";
import dynamic from "next/dynamic";
import {
  Banknote,
  Check,
  ImageIcon,
  MoreHorizontal,
  Trash2,
  Undo2,
  X,
  Zap,
} from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@merqo/ui/primitives";

import { parseOrderItems } from "@/lib/schemas";
import { isNil } from "@/lib/utils";
import { ADVANCE, isTerminal, needsPaymentReview } from "@/lib/orders";
import { ticketOptions, type OptionCodes } from "@/lib/ticket";
import type { BoardOrder, OrderStatus, PaymentStatus } from "@/lib/types";

// Only needed once a vendor opens a claimed order's proof, so it is kept out
// of the board's initial bundle, same next/dynamic pattern as PayPanel.
const PaymentProofViewer = dynamic(() =>
  import("./payment-proof-viewer").then((m) => m.PaymentProofViewer),
);

// The proof photo opens in a modal so the ticket never grows, and the vendor
// accepts or declines the claim from there. Factored out of OrderCard's own
// render to keep its cognitive complexity down. Renders only when the caller
// has already established the order is claimed and not yet reviewed.
function ProofReview({
  order,
  amountDue,
  startsOrder,
  busy,
  onAccept,
  onDecline,
}: {
  order: BoardOrder;
  amountDue: string | null;
  startsOrder: boolean;
  busy: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const [open, setOpen] = useState(false);
  const decide = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <div className="px-3 pb-2">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full gap-1.5 border-dashed text-xs font-semibold text-muted-foreground"
          >
            <ImageIcon className="size-3.5" aria-hidden="true" />
            View payment proof
          </Button>
        </DialogTrigger>
        {/* Portaled, but React still bubbles its clicks to the ticket, whose
            tap handler would toggle the ticket's selection. */}
        <DialogContent
          className="max-h-[90dvh] overflow-y-auto sm:max-w-md"
          onClick={(event) => event.stopPropagation()}
        >
          <DialogHeader>
            <DialogTitle>Payment proof</DialogTitle>
            <DialogDescription>
              {order.customer_name}
              {amountDue && ` · ${amountDue}`}
            </DialogDescription>
          </DialogHeader>
          <PaymentProofViewer
            orderId={order.id}
            expectedAmountCents={order.total_cents}
          />
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 text-base font-semibold text-destructive hover:text-destructive"
              onClick={decide(onDecline)}
              disabled={busy}
            >
              <X className="size-4" aria-hidden="true" /> Decline
            </Button>
            <Button
              type="button"
              className="h-11 bg-status-payment-claimed text-base font-bold text-solid-foreground hover:bg-status-payment-claimed/90"
              onClick={decide(onAccept)}
              disabled={busy}
            >
              <Check className="size-4" aria-hidden="true" />
              {startsOrder ? "Accept & start" : "Accept payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export type PendingUndo = {
  revertTo: OrderStatus;
  revertFrom: OrderStatus;
  prevPaymentStatus: PaymentStatus;
  // Which action this undo reverts — advanceOrder's plain transition, or
  // confirmPaymentAndStart's merged one, which needs its own revert function
  // (see revertPaymentAndStart's own doc comment for why).
  action: "advance" | "paymentAndStart";
};

/** Dispatch a pending undo to the server action that made the original change. */
// The payment buttons carry the longest labels on the ticket (the payment
// label plus the amount, or "Mark paid & start"). On a narrow card, three
// across on a tablet, one line of that overflowed the button, so these wrap
// and grow instead: a minimum of the usual height, never a fixed one.
const PAYMENT_BUTTON =
  "h-auto min-h-11 w-full rounded-lg bg-status-payment-claimed py-2 text-left text-base leading-tight font-bold whitespace-normal text-solid-foreground hover:bg-status-payment-claimed/90";

// The amount owed, set off at the far end of a payment button. Absent for an
// order with no prices, where there is nothing to check.
function AmountDue({ amount }: { amount: string | null }) {
  if (isNil(amount)) return null;
  return <span className="ml-auto pl-3 font-mono tabular-nums">{amount}</span>;
}

// Everything that is not "the next step" lives behind this, so the ticket
// carries one button and a mis-tap with wet hands lands on nothing
// destructive. Renders nothing when neither action applies.
export function TicketMenu({
  number,
  disabled,
  onBump,
  onCancel,
}: {
  number: string | null;
  disabled: boolean;
  onBump?: () => void;
  onCancel?: () => void;
}) {
  if (!onBump && !onCancel) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="-mr-2 size-10 rounded-full text-muted-foreground"
          aria-label={`More actions for order #${number}`}
          disabled={disabled}
        >
          <MoreHorizontal className="size-5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-44 max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto"
      >
        {onBump && (
          <DropdownMenuItem onSelect={onBump} className="py-2.5">
            <Zap className="size-4" aria-hidden="true" />
            Bump to front
          </DropdownMenuItem>
        )}
        {onCancel && (
          // The destructive variant, not a text class: the item's own rule
          // mutes any icon without a colour class, so only the variant turns
          // the Trash2 red with the words.
          <DropdownMenuItem
            variant="destructive"
            onSelect={onCancel}
            className="py-2.5"
          >
            <Trash2 className="size-4" aria-hidden="true" />
            Cancel order
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Every customisation is on the ticket with nothing to open: whoever is making
// the order needs all of it, and a collapsed ticket cost a tap per order. They
// are kept short instead, as the vendor's own codes where set (see
// ticketOptions).
export function TicketItems({
  items,
  optionCodes,
  showPrices,
  discountCode,
  discountCents = 0,
  discountLabel,
}: {
  items: ReturnType<typeof parseOrderItems>;
  optionCodes?: OptionCodes;
  showPrices: boolean;
  discountCode?: string | null;
  discountCents?: number;
  discountLabel?: string | null;
}) {
  return (
    <ul className="space-y-1.5 px-3 py-2">
      {items.map((item, i) => {
        const options = ticketOptions(item, optionCodes);
        return (
          <li key={i}>
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 text-base leading-snug font-medium break-words">
                <span className="font-mono font-bold">{item.quantity}×</span>{" "}
                {item.name}
              </p>
              {showPrices && (
                <span className="shrink-0 font-mono text-sm text-muted-foreground">
                  {item.price_cents === null || item.price_cents === undefined
                    ? "Free"
                    : formatMoney(item.price_cents * item.quantity)}
                </span>
              )}
            </div>
            {options.length > 0 && (
              <p className="mt-0.5 flex flex-wrap pl-7 text-sm leading-snug font-medium text-foreground/80">
                {options.map((option, j) => (
                  <span
                    key={j}
                    className="break-words after:mx-1.5 after:text-muted-foreground/60 after:content-['·'] last:after:content-none"
                  >
                    {option}
                  </span>
                ))}
              </p>
            )}
          </li>
        );
      })}
      {(discountLabel || discountCode) && discountCents > 0 && (
        <li className="flex items-baseline justify-between gap-3 text-sm font-medium text-muted-foreground">
          <span>
            {discountLabel ?? (
              <>
                Code <span className="font-mono font-bold">{discountCode}</span>
              </>
            )}
          </span>
          {showPrices && (
            <span className="font-mono">-{formatMoney(discountCents)}</span>
          )}
        </li>
      )}
    </ul>
  );
}

// The foot of the ticket: at most one next step (or its undo), the payment
// check when money is outstanding, and the history list's date and total.
// Split out of OrderCard so each reads as one concern.
export function TicketActions({
  order,
  status,
  payStatus,
  updating,
  amountDue,
  pendingUndo,
  undoMs,
  remainingAutoClearMs,
  showDate,
  onConfirmPayment,
  onConfirmPaymentAndStart,
  onDeclinePayment,
  onAdvance,
  onUndo,
  onRestore,
}: {
  order: BoardOrder;
  status: OrderStatus;
  payStatus: PaymentStatus;
  updating: boolean;
  amountDue: string | null;
  pendingUndo: PendingUndo | null;
  undoMs: number;
  remainingAutoClearMs: number | null;
  showDate: boolean;
  onConfirmPayment: () => void;
  onConfirmPaymentAndStart: () => void;
  onDeclinePayment: () => void;
  onAdvance: () => void;
  onUndo: () => void;
  onRestore: () => void;
}) {
  const closed = isTerminal(status);
  const advance = ADVANCE[status];
  const paymentReviewNeeded = needsPaymentReview(status, payStatus);
  const priced = amountDue !== null && amountDue !== undefined;

  return (
    <div className="mt-auto">
      {/* Proof-photo review modal — only once a customer has actually
          claimed payment (a proof photo only exists then). Covers both
          payment-review button shapes below (the plain confirm button and
          the merged "Mark paid & start" one), since both require
          payStatus === "claimed". The order row no longer says whether a
          photo exists: paykit holds it, so the viewer finds out when opened.
          Accepting a still-pending order starts it, same as the merged
          button. */}
      {status !== "cancelled" && payStatus === "claimed" && (
        <ProofReview
          order={order}
          amountDue={amountDue}
          startsOrder={paymentReviewNeeded}
          busy={updating}
          onAccept={
            paymentReviewNeeded ? onConfirmPaymentAndStart : onConfirmPayment
          }
          onDecline={onDeclinePayment}
        />
      )}

      {/* Completed unpaid orders retain settlement; cancelled orders never prompt for payment. */}
      {status !== "cancelled" &&
        status !== "pending" &&
        payStatus === "claimed" && (
          <div className="px-3 pb-2">
            <Button
              className={PAYMENT_BUTTON}
              onClick={onConfirmPayment}
              disabled={updating}
            >
              <Banknote className="size-5" /> Mark paid
              <AmountDue amount={amountDue} />
            </Button>
          </div>
        )}
      {status !== "cancelled" &&
        status !== "pending" &&
        payStatus === "pending" && (
          <div className="px-3 pb-2">
            <Button
              size="sm"
              className="h-10 w-full rounded-lg bg-status-payment-claimed font-semibold text-solid-foreground hover:bg-status-payment-claimed/90"
              onClick={onConfirmPayment}
              disabled={updating}
            >
              Mark paid
              <AmountDue amount={amountDue} />
            </Button>
          </div>
        )}

      {/* Reconciled "Mark paid & start" review action — see
          paymentReviewNeeded above. */}
      {!closed && paymentReviewNeeded && (
        <div className="px-3 pb-2">
          <Button
            className={PAYMENT_BUTTON}
            onClick={onConfirmPaymentAndStart}
            disabled={updating}
          >
            <Banknote className="size-5" /> Mark paid &amp; start
            <AmountDue amount={amountDue} />
          </Button>
        </div>
      )}

      {/* Stays visible through a pending undo window even once `closed`
          (e.g. a just-completed order) — otherwise the undo affordance
          itself would vanish along with the row. */}
      {(!closed || pendingUndo) &&
        (pendingUndo && status === pendingUndo.revertFrom ? (
          // Instant tap, no confirm gate on the advance itself — this is
          // the recovery path instead: a few seconds to catch a mis-tap,
          // draining left-to-right so the deadline is visible at a glance.
          <div className="px-3 pb-3">
            <Button
              type="button"
              variant="outline"
              className="relative h-11 w-full overflow-hidden rounded-lg text-base font-semibold"
              onClick={onUndo}
              disabled={updating}
            >
              <span
                className="undo-bar absolute inset-y-0 left-0 bg-foreground/10"
                style={{ animationDuration: `${undoMs}ms` }}
                aria-hidden="true"
              />
              <span className="relative flex items-center gap-1.5">
                <Undo2 className="size-4" /> Undo
              </span>
            </Button>
          </div>
        ) : (
          advance &&
          !paymentReviewNeeded && (
            <div className="px-3 pb-3">
              <Button
                className="relative h-11 w-full overflow-hidden rounded-lg text-base font-semibold"
                onClick={onAdvance}
                disabled={updating}
              >
                {remainingAutoClearMs !== null &&
                  remainingAutoClearMs !== undefined && (
                    <span
                      className="autoclear-bar absolute inset-y-0 left-0 bg-scrim/10"
                      style={{
                        animationDuration: `${remainingAutoClearMs}ms`,
                      }}
                      aria-hidden="true"
                    />
                  )}
                <span className="relative">{advance.label}</span>
              </Button>
            </div>
          )
        ))}

      {closed && !pendingUndo && order.auto_completed && (
        <div className="px-3 pb-3">
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full rounded-lg text-base font-semibold"
            onClick={onRestore}
            disabled={updating}
          >
            <Undo2 className="size-4" /> Restore to ready
          </Button>
        </div>
      )}

      {showDate && (
        <div className="flex items-baseline justify-between border-t border-border/60 px-3 py-2 font-mono text-xs text-muted-foreground">
          <span>
            <Timestamp value={order.created_at} variant="datetime" />
          </span>
          {priced && (
            <span className="text-sm font-bold text-foreground">
              <Money cents={order.total_cents} />
            </span>
          )}
        </div>
      )}
    </div>
  );
}
