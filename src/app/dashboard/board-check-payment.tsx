"use client";

import { useRef, type RefObject } from "react";
import {
  CheckPaymentDialog,
  type CheckPaymentTarget,
} from "@/components/board/check-payment-dialog";
import type { BoardOrder } from "@/lib/types";

// The ticket's button may have gone, or sit in a phone section that is hidden,
// so the board itself takes the focus then.
function returnFocus(orderId: string | null, board: HTMLElement | null) {
  const button = orderId
    ? board?.querySelector<HTMLElement>(`[data-check-payment="${orderId}"]`)
    : null;
  button?.focus();
  if (!button || document.activeElement !== button)
    board?.focus({ preventScroll: true });
}

/**
 * The one Check payment pop-up, held above the columns: a ticket that moves
 * column or leaves the board while it is open must not take it, or the message
 * in it, along.
 */
export function BoardCheckPayment({
  target,
  orders,
  waitsForArrival,
  boardRef,
  onClose,
  onDecided,
}: {
  target: CheckPaymentTarget | null;
  orders: BoardOrder[];
  waitsForArrival: ReadonlySet<string>;
  boardRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onDecided: () => void;
}) {
  const settled = useRef(false);
  if (!target) return null;
  const order = orders.find((o) => o.id === target.orderId);
  return (
    <CheckPaymentDialog
      key={target.orderId}
      {...target}
      willStart={
        order?.status === "pending" && !waitsForArrival.has(order.booth_id)
      }
      onClose={(done) => {
        settled.current = done;
        onClose();
      }}
      onCloseFocus={() =>
        returnFocus(settled.current ? null : target.orderId, boardRef.current)
      }
      onDecided={onDecided}
    />
  );
}
