"use client";

import { Money, Timestamp, formatMoney } from "@merqo/ui";
import { ExternalLink, MoreHorizontal, Trash2, Undo2, Zap } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@merqo/ui/primitives";

import { parseOrderItems } from "@/lib/schemas";
import { isNil } from "@/lib/utils";
import { ADVANCE, isTerminal, needsPaymentReview } from "@/lib/orders";
import { paykitConfirmUrl } from "@/lib/paykit/review-url";
import { useReturnTo } from "@/lib/paykit/use-return-to";
import { ticketOptions, type OptionCodes } from "@/lib/ticket";
import type { BoardOrder, OrderStatus, PaymentStatus } from "@/lib/types";

export type PendingUndo = {
  revertTo: OrderStatus;
  revertFrom: OrderStatus;
  prevPaymentStatus: PaymentStatus;
};

const PAYMENT_LABEL: Partial<Record<PaymentStatus, string>> = {
  confirmed: "Paid",
  claimed: "Payment claimed",
  pending: "Awaiting payment",
};

// Read-only: the vendor confirms or declines in paykit, which reports back.
function PaymentReview({
  order,
  payStatus,
  amountDue,
}: {
  order: BoardOrder;
  payStatus: PaymentStatus;
  amountDue: string | null;
}) {
  const returnTo = useReturnTo();
  const label = PAYMENT_LABEL[payStatus];
  if (!label) return null;
  const reviewable = payStatus !== "confirmed";
  return (
    <div className="px-3 pb-2">
      <p className="pb-1 text-sm font-semibold">{label}</p>
      {reviewable && (
        <Button
          asChild
          className="h-auto min-h-11 w-full rounded-lg bg-status-payment-claimed py-2 text-left text-base leading-tight font-bold whitespace-normal text-solid-foreground hover:bg-status-payment-claimed/90"
        >
          <a
            href={paykitConfirmUrl(order.id, returnTo)}
            target="_blank"
            rel="noreferrer"
            onClick={(event) => event.stopPropagation()}
          >
            <ExternalLink className="size-5" aria-hidden="true" /> Review
            payment
            {!isNil(amountDue) && (
              <span className="ml-auto pl-3 font-mono tabular-nums">
                {amountDue}
              </span>
            )}
          </a>
        </Button>
      )}
    </div>
  );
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
// paykit review link when money is outstanding, and the history list's date and total.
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
  onAdvance,
  onUndo,
  onRestore,
  onNoShow,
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
  onAdvance: () => void;
  onUndo: () => void;
  onRestore: () => void;
  onNoShow?: () => void;
}) {
  const closed = isTerminal(status);
  const advance = ADVANCE[status];
  const paymentReviewNeeded = needsPaymentReview(status, payStatus);
  const priced = amountDue !== null && amountDue !== undefined;

  return (
    <div className="mt-auto">
      {status !== "cancelled" && (
        <PaymentReview
          order={order}
          payStatus={payStatus}
          amountDue={amountDue}
        />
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

      {onNoShow &&
        status === "ready" &&
        payStatus === "not_required" &&
        !pendingUndo && (
          // A quiet outline button under the primary step: it cancels the
          // order, so it must not compete with "Mark picked up" for a tap.
          <div className="px-3 pb-3">
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full rounded-lg text-base font-semibold text-muted-foreground"
              onClick={onNoShow}
              disabled={updating}
            >
              Not collected
            </Button>
          </div>
        )}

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
