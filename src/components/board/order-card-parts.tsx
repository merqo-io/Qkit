"use client";

import { Money, Timestamp, formatMoney } from "@merqo/ui";
import {
  ArrowLeft,
  Ban,
  CircleSlash,
  MoreHorizontal,
  Printer,
  Undo2,
  UserCheck,
  Zap,
} from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@merqo/ui/primitives";

import type { CardTheme } from "@/lib/card-theme";
import { parseOrderItems } from "@/lib/schemas";
import { ADVANCE, isTerminal, needsPaymentReview } from "@/lib/orders";
import { paykitConfirmUrl } from "@/lib/paykit/review-url";
import { useReturnTo } from "@/lib/paykit/use-return-to";
import { ticketOptions, type OptionCodes } from "@/lib/ticket";
import type { BoardOrder, OrderStatus, PaymentStatus } from "@/lib/types";

// Everything that is not "the next step" lives behind this, so the ticket
// carries one button and a mis-tap with wet hands lands on nothing
// destructive. The destructive Cancel sits last, under a divider.
export function TicketMenu({
  number,
  disabled,
  onCheckIn,
  onMoveBack,
  onReprint,
  printLabel,
  onBump,
  onNoShow,
  onCancel,
}: {
  number: string | null;
  disabled: boolean;
  onCheckIn?: () => void;
  onMoveBack?: () => void;
  onReprint?: () => void;
  printLabel?: string;
  onBump?: () => void;
  onNoShow?: () => void;
  onCancel?: () => void;
}) {
  const actions = [
    onCheckIn,
    onMoveBack,
    onReprint,
    onBump,
    onNoShow,
    onCancel,
  ];
  if (!actions.some(Boolean)) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-card-menu
          className="-mt-1 -mr-2 size-10 rounded-full text-muted-foreground"
          aria-label={`More actions for order #${number}`}
          disabled={disabled}
        >
          <MoreHorizontal className="size-5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-(--radix-dropdown-menu-content-available-height) min-w-48 overflow-y-auto"
      >
        {onCheckIn && (
          <DropdownMenuItem onSelect={onCheckIn} className="h-11">
            <UserCheck className="size-4" aria-hidden="true" />
            Customer is here
          </DropdownMenuItem>
        )}
        {onMoveBack && (
          <DropdownMenuItem onSelect={onMoveBack} className="h-11">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Move back
          </DropdownMenuItem>
        )}
        {onReprint && (
          <DropdownMenuItem onSelect={onReprint} className="h-11">
            <Printer className="size-4" aria-hidden="true" />
            {printLabel}
          </DropdownMenuItem>
        )}
        {onBump && (
          <DropdownMenuItem onSelect={onBump} className="h-11">
            <Zap className="size-4" aria-hidden="true" />
            Bump to front
          </DropdownMenuItem>
        )}
        {onNoShow && (
          <DropdownMenuItem onSelect={onNoShow} className="h-11">
            <CircleSlash className="size-4" aria-hidden="true" />
            Not collected
          </DropdownMenuItem>
        )}
        {onCancel && (
          <>
            <div role="separator" className="my-1 border-t border-border" />
            {/* The destructive variant, not a text class: the item's own rule
                mutes any icon without a colour class, so only the variant
                turns the icon red with the words. */}
            <DropdownMenuItem
              variant="destructive"
              onSelect={onCancel}
              className="h-11"
            >
              <Ban className="size-4" aria-hidden="true" />
              Cancel order
            </DropdownMenuItem>
          </>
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
  theme = "clean",
  optionCodes,
  showPrices,
  discountCode,
  discountCents = 0,
  discountLabel,
}: {
  items: ReturnType<typeof parseOrderItems>;
  theme?: CardTheme;
  optionCodes?: OptionCodes;
  showPrices: boolean;
  discountCode?: string | null;
  discountCents?: number;
  discountLabel?: string | null;
}) {
  if (theme === "receipt") {
    return (
      <ReceiptItems
        items={items}
        optionCodes={optionCodes}
        showPrices={showPrices}
        discountCode={discountCode}
        discountCents={discountCents}
        discountLabel={discountLabel}
      />
    );
  }
  return (
    <ul className="mt-3 grid grid-cols-[22px_1fr] gap-x-2 gap-y-2 text-[15px]">
      {items.map((item, i) => {
        const options = ticketOptions(item, optionCodes);
        return (
          <li key={i} className="col-span-2 grid grid-cols-subgrid gap-y-1">
            <span className="font-mono">{item.quantity}</span>
            <div className="flex min-w-0 items-baseline justify-between gap-3">
              <p className="min-w-0 leading-snug font-medium break-words">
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
              <div className="col-start-2 grid gap-0.5 border-l-2 border-border pl-2.5 text-[13px] leading-snug text-muted-foreground">
                {options.map((option, j) => (
                  <span key={j} className="break-words">
                    {option}
                  </span>
                ))}
              </div>
            )}
          </li>
        );
      })}
      {(discountLabel || discountCode) && discountCents > 0 && (
        <li className="col-span-2 flex items-baseline justify-between gap-3 text-[13px] text-muted-foreground">
          <span>
            {discountLabel ?? (
              <>
                Code <span className="font-mono">{discountCode}</span>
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

// The Receipt skin reads like a till slip: "2 x Kopi O", each choice on its own
// line behind a plus and indented 16px.
function ReceiptItems({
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
    <ul className="mt-3 grid gap-2 border-t border-dashed border-border pt-2.5 text-sm">
      {items.map((item, i) => (
        <li key={i} className="grid gap-0.5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 break-words">
              {item.quantity} x {item.name}
            </p>
            {showPrices && (
              <span className="shrink-0 text-muted-foreground">
                {item.price_cents === null || item.price_cents === undefined
                  ? "Free"
                  : formatMoney(item.price_cents * item.quantity)}
              </span>
            )}
          </div>
          {ticketOptions(item, optionCodes).map((option, j) => (
            <p
              key={j}
              className="pl-4 text-xs break-words text-muted-foreground"
            >
              + {option}
            </p>
          ))}
        </li>
      ))}
      {(discountLabel || discountCode) && discountCents > 0 && (
        <li className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
          <span>{discountLabel ?? `Code ${discountCode}`}</span>
          {showPrices && <span>-{formatMoney(discountCents)}</span>}
        </li>
      )}
    </ul>
  );
}

const BUTTON_CLASS = "h-12 w-full rounded-lg text-base font-medium";
// Auto-clear drain: the track is the primary colour washed into the card and
// the fill, the full primary, spans the whole button and shrinks away.
const DRAIN_TRACK_CLASS =
  "bg-[color-mix(in_oklch,var(--primary)_38%,var(--card))] hover:bg-[color-mix(in_oklch,var(--primary)_38%,var(--card))]";

// The one button on a card. It is labelled with the next step; a payment still
// to check replaces it, and a card whose customer has not arrived has none.
// Split out of OrderCard so each reads as one concern.
export function TicketActions({
  order,
  status,
  payStatus,
  updating,
  awaitingArrival,
  remainingAutoClearMs,
  showDate,
  onAdvance,
  onRestore,
}: {
  order: BoardOrder;
  status: OrderStatus;
  payStatus: PaymentStatus;
  updating: boolean;
  awaitingArrival: boolean;
  remainingAutoClearMs: number | null;
  showDate: boolean;
  onAdvance: () => void;
  onRestore: () => void;
}) {
  const returnTo = useReturnTo();
  const closed = isTerminal(status);
  const advance = ADVANCE[status];
  const checkPayment =
    !closed &&
    (payStatus === "claimed" || needsPaymentReview(status, payStatus));
  const waitingOnCustomer = awaitingArrival && status === "pending";
  const draining = remainingAutoClearMs !== null;

  return (
    <div className="mt-auto">
      {checkPayment ? (
        <div className="px-4 pt-3.5">
          <Button asChild className={BUTTON_CLASS}>
            <a
              href={paykitConfirmUrl(order.id, returnTo)}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => event.stopPropagation()}
            >
              Check payment
            </a>
          </Button>
        </div>
      ) : (
        !closed &&
        advance &&
        !waitingOnCustomer && (
          <div className="px-4 pt-3.5">
            <Button
              className={`${BUTTON_CLASS} relative overflow-hidden ${draining ? DRAIN_TRACK_CLASS : ""}`}
              onClick={onAdvance}
              disabled={updating}
            >
              {draining && (
                <span
                  className="autoclear-bar absolute inset-0 bg-primary"
                  style={{ animationDuration: `${remainingAutoClearMs}ms` }}
                  aria-hidden="true"
                />
              )}
              <span className="relative">{advance.label}</span>
            </Button>
          </div>
        )
      )}

      {closed && order.auto_completed && (
        <div className="px-4 pt-3.5">
          <Button
            type="button"
            variant="outline"
            className={BUTTON_CLASS}
            onClick={onRestore}
            disabled={updating}
          >
            <Undo2 className="size-4" /> Restore to ready
          </Button>
        </div>
      )}

      {showDate && (
        <div className="mx-4 mt-3.5 flex items-baseline justify-between border-t border-border pt-2.5 font-mono text-xs text-muted-foreground">
          <span>
            <Timestamp value={order.created_at} variant="datetime" />
          </span>
          {order.total_cents > 0 && (
            <span className="text-sm font-medium text-foreground">
              <Money cents={order.total_cents} />
            </span>
          )}
        </div>
      )}
    </div>
  );
}
