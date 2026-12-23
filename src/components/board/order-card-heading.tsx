"use client";

import { Zap } from "lucide-react";
import { Checkbox } from "@merqo/ui/primitives";

import { boothDotTitle } from "@/lib/booth/color";
import { splitTrailingDigit } from "@/lib/orders";
import type { BoardOrder } from "@/lib/types";
import { TicketMenu } from "./order-card-parts";

function showsWalkupTag(order: BoardOrder): boolean {
  return (
    order.source === "walkup" &&
    order.customer_name.trim().toLowerCase() !== "walk-up"
  );
}

type MenuActions = {
  onMoveBack?: () => void;
  onReprint?: () => void;
  printLabel?: string;
  onBump?: () => void;
  onNoShow?: () => void;
  onCancel?: () => void;
};

/** The card's top block: select box, booth, number, name and "more" menu. */
export function TicketHeading({
  order,
  number,
  closed,
  bumped,
  boothName,
  boothColor,
  selectable,
  selected,
  onToggleSelect,
  menuDisabled,
  menu,
}: {
  order: BoardOrder;
  number: string | null;
  closed: boolean;
  bumped: boolean;
  boothName?: string;
  boothColor?: string;
  selectable: boolean;
  selected: boolean;
  onToggleSelect?: (orderId: string) => void;
  menuDisabled: boolean;
  menu: MenuActions;
}) {
  const numberSplit = splitTrailingDigit(number);
  return (
    <div data-card-heading className="flex items-start gap-2.5">
      {selectable && (
        // The label is the touch target: the box itself is 16px, far too
        // small to hit mid-service, so the padding around it (pulled back
        // with a matching negative margin, leaving the layout as it was)
        // makes 44px of it tappable.
        <label className="-m-3.5 flex shrink-0 cursor-pointer p-3.5">
          <Checkbox
            className="mt-1.5"
            checked={selected}
            onCheckedChange={() => onToggleSelect?.(order.id)}
            aria-label={`Select order #${number}`}
          />
        </label>
      )}
      <div className="min-w-0 flex-1">
        {/* Only in multi-booth view. Same boothColors() colour as the board's
            filter, so the colour still carries onto the ticket, but as one
            quiet line: the number below is what gets called out. */}
        {boothName && (
          <p
            data-card-booth
            className="mb-1.5 flex items-center gap-1.5 text-xs tracking-wide text-muted-foreground uppercase"
          >
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: boothColor }}
              title={boothDotTitle(boothName)}
              aria-hidden="true"
            />
            <span className="truncate">{boothName}</span>
          </p>
        )}
        {/* The number is the most-scanned thing on the board, read
            one-handed and often with wet hands, so it is the largest thing
            on the card and nothing else competes with it. */}
        <div
          data-card-number-row
          className="flex flex-wrap items-center gap-x-2.5 gap-y-1"
        >
          <h3 className="font-mono text-[34px] leading-none">
            #{numberSplit.lead}
            {/* Emphasized: staff slotting a pickup by a physical shelf's
                last-digit position (bubble-tea-chain style) read this digit
                first. */}
            <span className="text-digit">{numberSplit.last}</span>
          </h3>
          {!closed && bumped && (
            <Zap
              className="size-4 shrink-0 text-primary"
              aria-label="Manually bumped to the front of the queue"
            />
          )}
        </div>
        {/* Wrapped, not truncated: this name is what staff write on the cup
            and call out, so a cut-off one is a mix-up waiting to happen. A
            walk-up has no phone to notify, so staff need to know to call
            it. */}
        <p className="mt-1.5 text-[15px] leading-snug font-medium break-words">
          {order.customer_name}
          {order.is_test && (
            <span
              data-test-badge
              className="ml-2 rounded-md border border-dashed border-muted-foreground px-1.5 py-0.5 align-middle text-xs font-semibold tracking-wide text-muted-foreground uppercase"
            >
              Test
            </span>
          )}
          {showsWalkupTag(order) && (
            <span className="font-normal text-muted-foreground">
              {" "}
              · walk-up
            </span>
          )}
        </p>
      </div>
      <TicketMenu number={number} disabled={menuDisabled} {...menu} />
    </div>
  );
}
