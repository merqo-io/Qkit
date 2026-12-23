"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { fireNewOrderNotification, playSound } from "@/lib/order-alerts";
import { isTerminal } from "@/lib/orders";
import { isNil } from "@/lib/utils";
import type { BoardOrder, BoardSettings } from "@/lib/types";
import { useAwayBadge } from "./use-away-badge";

const REFRESH_MIN_GAP_MS = 5000;
// A refetch after an outage can bring a whole queue: past this many, one
// summary toast stands in for the rest.
const MAX_ORDER_TOASTS = 3;

function isNumbered(order: BoardOrder): boolean {
  return !isNil(order.order_number);
}

// booths is not in the realtime publication, so another device's Start new
// service only reaches this board through a server re-read. Throttled with a
// trailing call so a burst of orders costs one render and the last still lands.
function useThrottledRefresh() {
  const router = useRouter();
  const lastRefreshAt = useRef(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    },
    [],
  );
  return function refreshThrottled() {
    const wait = REFRESH_MIN_GAP_MS - (Date.now() - lastRefreshAt.current);
    if (wait <= 0) {
      lastRefreshAt.current = Date.now();
      router.refresh();
      return;
    }
    if (refreshTimer.current) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      lastRefreshAt.current = Date.now();
      router.refresh();
    }, wait);
  };
}

/**
 * Chime, toast, tab badge and desktop notification the first time the board sees
 * an order with its number, however it arrived (realtime insert or update,
 * refetch, refreshed server render), plus the bookkeeping that keeps this
 * board's own walk-up placements from alerting about themselves. A pay-first
 * order has no number until the customer claims payment.
 *
 * newOrderNumberRef is read at alert time and assigned by the board once the
 * day's numbering is known.
 */
export function useNewOrderAlerts({
  boothName,
  boardSettings,
  initialOrders,
}: {
  boothName: Map<string, string>;
  boardSettings: BoardSettings;
  initialOrders: BoardOrder[];
}) {
  const refreshThrottled = useThrottledRefresh();
  const bumpAway = useAwayBadge();
  const newOrderNumberRef = useRef(
    (_boothId: string, orderNumber: string) => orderNumber,
  );
  // Ids already accounted for, so a status change, undo, Move back or restore
  // never alerts again. What the page opened with is old news.
  const seenIds = useRef(
    new Set(initialOrders.filter(isNumbered).map((order) => order.id)),
  );

  // Walk-up orders this board placed itself, by booth and permanent number. The
  // dialog already says "Order #003 added to the board", so seeing it must not
  // chime and toast again. Kept until seen: a board that was cut off can first
  // see the order minutes later. Other devices never have these and still alert.
  const ownWalkups = useRef(new Set<string>());
  // The order can show up before placeWalkupOrder returns the number, so while
  // a placement is in flight a walk-up waits here until it is known.
  const walkupsInFlight = useRef(0);
  const heldWalkupAlerts = useRef<BoardOrder[]>([]);

  // True for a walk-up that must not be announced now: either this board's own,
  // or possibly its own and held until the placement returns.
  function suppressWalkup(order: BoardOrder): boolean {
    if (order.source !== "walkup") return false;
    if (ownWalkups.current.delete(`${order.booth_id}:${order.order_number}`))
      return true;
    if (walkupsInFlight.current === 0) return false;
    heldWalkupAlerts.current.push(order);
    return true;
  }

  function observeOrders(orders: BoardOrder[]) {
    const fresh = orders.filter(
      (order) => isNumbered(order) && !seenIds.current.has(order.id),
    );
    if (fresh.length === 0) return;
    for (const order of fresh) seenIds.current.add(order.id);
    refreshThrottled();
    alertNewOrders(
      fresh.filter(
        (order) =>
          order.status !== "ready" &&
          !isTerminal(order.status) &&
          !suppressWalkup(order),
      ),
    );
  }

  function handleWalkupPlacing() {
    walkupsInFlight.current += 1;
  }

  // orderNumber is the permanent number, or null when the placement failed.
  function handleWalkupPlaced(boothId: string, orderNumber: string | null) {
    walkupsInFlight.current = Math.max(0, walkupsInFlight.current - 1);
    if (!isNil(orderNumber))
      ownWalkups.current.add(`${boothId}:${orderNumber}`);
    const held = heldWalkupAlerts.current;
    heldWalkupAlerts.current = [];
    alertNewOrders(held.filter((order) => !suppressWalkup(order)));
  }

  function shownNumber(order: BoardOrder): string {
    return newOrderNumberRef.current(order.booth_id, order.order_number!);
  }

  function alertNewOrders(orders: BoardOrder[]) {
    if (orders.length === 0) return;
    void playSound(boardSettings.sound_id);
    const oldestFirst = [...orders].sort((a, b) =>
      a.created_at.localeCompare(b.created_at),
    );
    for (const order of oldestFirst.slice(0, MAX_ORDER_TOASTS)) {
      const shown = shownNumber(order);
      toast(`New order #${shown} · ${order.customer_name}`);
      if (document.hidden && boardSettings.desktop_notify) {
        void fireNewOrderNotification(
          boothName.get(order.booth_id) ?? "QKit",
          shown,
        );
      }
    }
    const rest = orders.length - MAX_ORDER_TOASTS;
    if (rest > 0) toast(`${rest} more new order${rest === 1 ? "" : "s"}`);
    if (document.hidden) orders.forEach(() => bumpAway());
  }

  return {
    observeOrders,
    handleWalkupPlacing,
    handleWalkupPlaced,
    newOrderNumberRef,
  };
}
