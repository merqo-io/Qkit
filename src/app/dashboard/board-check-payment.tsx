"use client";

import { useRef, useState, type RefObject } from "react";
import {
  CheckPaymentDialog,
  type CheckPaymentTarget,
} from "@/components/board/check-payment-dialog";
import { awaitsPaymentCheck } from "@/lib/orders";
import type { BoardOrder } from "@/lib/types";
import { isNil } from "@/lib/utils";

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
  visible,
  toTarget,
  onSelect,
  waitsForArrival,
  boardRef,
  onClose,
  onDecided,
}: {
  target: CheckPaymentTarget | null;
  orders: BoardOrder[];
  /** What the board shows under its booth filter: where "next" comes from. */
  visible: BoardOrder[];
  toTarget: (order: BoardOrder) => CheckPaymentTarget;
  onSelect: (target: CheckPaymentTarget) => void;
  waitsForArrival: ReadonlySet<string>;
  boardRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onDecided: () => void;
}) {
  const settled = useRef(false);
  // Accepted in this run of the pop-up: the board may not have re-read them yet.
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  if (!target) return null;
  const order = orders.find((o) => o.id === target.orderId);
  // Longest waiting first.
  const queue = visible
    .filter(
      (o) =>
        o.id !== target.orderId &&
        !done.has(o.id) &&
        !isNil(o.order_number) &&
        awaitsPaymentCheck(o.status, o.payment_status),
    )
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  return (
    <CheckPaymentDialog
      {...target}
      waiting={queue.length}
      followsOn={done.size > 0}
      onNext={() => {
        const [next] = queue;
        if (!next) return;
        setDone(new Set(done).add(target.orderId));
        onSelect(toTarget(next));
      }}
      willStart={
        order?.status === "pending" && !waitsForArrival.has(order.booth_id)
      }
      onClose={(wasSettled) => {
        settled.current = wasSettled;
        setDone(new Set());
        onClose();
      }}
      onCloseFocus={() =>
        returnFocus(settled.current ? null : target.orderId, boardRef.current)
      }
      onDecided={onDecided}
    />
  );
}
