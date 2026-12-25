"use client";

import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { fireNewOrderNotification, playSound } from "@/lib/order-alerts";
import { isTerminal } from "@/lib/orders";
import { isNil } from "@/lib/utils";
import type { BoardOrder, BoardSettings } from "@/lib/types";
import { useAwayBadge } from "./use-away-badge";
import { useOrderAlertsContext } from "./new-order-alerts-context";

const REFRESH_MIN_GAP_MS = 5000;
// A refetch after an outage can bring a whole queue: past this many, one
// summary toast stands in for the rest.
const MAX_ORDER_TOASTS = 3;

/** How the page the vendor is on words an alert. */
export type AlertSource = {
  boardSettings: BoardSettings;
  boothName: Map<string, string>;
  // The number each order is called by, in the order given.
  numbers: (orders: BoardOrder[]) => string[] | Promise<string[]>;
  // Takes the vendor to the board; absent on the board itself.
  openBoard?: () => void;
};

function isNumbered(order: BoardOrder): boolean {
  return !isNil(order.order_number);
}

// Walk-up orders this device placed itself, by booth and permanent number. The
// dialog already says "Order #003 added to the board", so seeing it must not
// chime and toast again. Kept until seen: a board that was cut off can first
// see the order minutes later. Other devices never have these and still alert.
function useOwnWalkups() {
  const own = useRef(new Set<string>());
  // The order can show up before placeWalkupOrder returns the number, so while
  // a placement is in flight a walk-up waits here until it is known.
  const inFlight = useRef(0);
  const held = useRef<BoardOrder[]>([]);
  return useMemo(() => {
    // True for a walk-up that must not be announced now: either this device's
    // own, or possibly its own and held until the placement returns.
    function suppress(order: BoardOrder): boolean {
      if (order.source !== "walkup") return false;
      if (own.current.delete(`${order.booth_id}:${order.order_number}`))
        return true;
      if (inFlight.current === 0) return false;
      held.current.push(order);
      return true;
    }
    return {
      suppress,
      placing() {
        inFlight.current += 1;
      },
      // orderNumber is the permanent number, or null when the placement
      // failed. Returns the held walk-ups that turned out to be someone else's.
      placed(boothId: string, orderNumber: string | null): BoardOrder[] {
        inFlight.current = Math.max(0, inFlight.current - 1);
        if (!isNil(orderNumber)) own.current.add(`${boothId}:${orderNumber}`);
        const waiting = held.current;
        held.current = [];
        return waiting.filter((order) => !suppress(order));
      },
    };
  }, []);
}

function useAnnounce(): (orders: BoardOrder[], source: AlertSource) => void {
  const bumpAway = useAwayBadge();
  return useCallback(
    (orders: BoardOrder[], source: AlertSource) => {
      if (orders.length === 0) return;
      const { boardSettings, boothName, openBoard } = source;
      void playSound(boardSettings.sound_id);
      const oldestFirst = [...orders]
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .slice(0, MAX_ORDER_TOASTS);
      const rest = orders.length - MAX_ORDER_TOASTS;
      const hidden = document.hidden;
      const show = (message: string) =>
        openBoard
          ? toast(message, {
              action: { label: "View", onClick: openBoard },
            })
          : toast(message);
      const showAll = (numbers: string[]) => {
        oldestFirst.forEach((order, i) => {
          show(`New order #${numbers[i]} · ${order.customer_name}`);
          if (hidden && boardSettings.desktop_notify) {
            void fireNewOrderNotification(
              boothName.get(order.booth_id) ?? "QKit",
              numbers[i],
            );
          }
        });
        if (rest > 0) show(`${rest} more new order${rest === 1 ? "" : "s"}`);
      };
      const numbers = source.numbers(oldestFirst);
      if (Array.isArray(numbers)) showAll(numbers);
      else void numbers.then(showAll);
      if (hidden) orders.forEach(() => bumpAway());
    },
    [bumpAway],
  );
}

/**
 * The one record of which orders have been accounted for. Chime, toast, tab
 * badge and desktop notification the first time an order is seen with its
 * number, however it arrived (realtime insert or update, refetch, refreshed
 * server render) and whichever page saw it, plus the bookkeeping that keeps
 * this device's own walk-up placements from alerting about themselves. A
 * pay-first order has no number until the customer claims payment.
 *
 * The board's source wins while it is attached; awaySource covers every other
 * page. The returned object never changes identity.
 */
export function useOrderAlerter(awaySource: RefObject<AlertSource>) {
  const boardSource = useRef<RefObject<AlertSource> | null>(null);
  // Ids already accounted for, so a status change, undo, Move back, restore or
  // a move between pages never alerts again.
  const seenIds = useRef(new Set<string>());
  // Until something has been looked at there is nothing to call an order new
  // against, so the first set of orders is taken as read.
  const hasBaseline = useRef(false);
  const walkups = useOwnWalkups();
  const announce = useAnnounce();

  return useMemo(() => {
    const current = () => (boardSource.current ?? awaySource).current;

    // Returns the orders not seen before, now marked as seen.
    function take(orders: BoardOrder[]): BoardOrder[] {
      const fresh = orders.filter(
        (order) => isNumbered(order) && !seenIds.current.has(order.id),
      );
      for (const order of fresh) seenIds.current.add(order.id);
      return fresh;
    }

    // True when any order was new to the vendor.
    function announceNew(orders: BoardOrder[]): boolean {
      const fresh = take(orders);
      if (fresh.length === 0) return false;
      announce(
        fresh.filter(
          (order) =>
            order.status !== "ready" &&
            !isTerminal(order.status) &&
            !walkups.suppress(order),
        ),
        current(),
      );
      return true;
    }

    function observe(orders: BoardOrder[]): boolean {
      const found = announceNew(orders);
      if (found) hasBaseline.current = true;
      return found;
    }

    return {
      observe,
      // An order known to have just arrived, so it is new even before there is
      // a read to compare it against. It is no such read itself.
      observeArrival(order: BoardOrder) {
        announceNew([order]);
      },
      // A page's full read of the active orders.
      observeSnapshot(orders: BoardOrder[]) {
        if (hasBaseline.current) return void observe(orders);
        take(orders);
        hasBaseline.current = true;
      },
      // loadError: the server read failed, so initialOrders proves nothing.
      attachBoard(
        source: RefObject<AlertSource>,
        initialOrders: BoardOrder[],
        loadError: boolean,
      ) {
        boardSource.current = source;
        if (!hasBaseline.current && !loadError) {
          take(initialOrders);
          hasBaseline.current = true;
        }
        return () => {
          boardSource.current = null;
        };
      },
      walkupPlacing: walkups.placing,
      walkupPlaced(boothId: string, orderNumber: string | null) {
        announce(walkups.placed(boothId, orderNumber), current());
      },
    };
  }, [announce, walkups, awaySource]);
}

export type OrderAlerter = ReturnType<typeof useOrderAlerter>;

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
      refreshTimer.current = null;
    },
    [],
  );
  return useCallback(() => {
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
  }, [router]);
}

/**
 * The board's side of the shared alerter: feeds it the orders the board has,
 * lends it the board's numbering, and refreshes the server render when a new
 * order lands.
 *
 * newOrderNumberRef is read at alert time and assigned by the board once the
 * day's numbering is known.
 */
export function useNewOrderAlerts({
  boothName,
  boardSettings,
  initialOrders,
  loadError = false,
}: {
  boothName: Map<string, string>;
  boardSettings: BoardSettings;
  initialOrders: BoardOrder[];
  loadError?: boolean;
}) {
  const { alerter } = useOrderAlertsContext();
  const refreshThrottled = useThrottledRefresh();
  const newOrderNumberRef = useRef(
    (_boothId: string, orderNumber: string) => orderNumber,
  );
  const numbers = (orders: BoardOrder[]) =>
    orders.map((o) => newOrderNumberRef.current(o.booth_id, o.order_number!));
  const source = useRef<AlertSource>({ boardSettings, boothName, numbers });
  useEffect(() => {
    source.current = { boardSettings, boothName, numbers };
  });

  const opened = useRef({ initialOrders, loadError });
  useEffect(() => {
    const detach = alerter.attachBoard(
      source,
      opened.current.initialOrders,
      opened.current.loadError,
    );
    return detach;
  }, [alerter]);

  return useMemo(
    () => ({
      observeOrders(orders: BoardOrder[]) {
        if (alerter.observe(orders)) refreshThrottled();
      },
      handleWalkupPlacing: alerter.walkupPlacing,
      handleWalkupPlaced: alerter.walkupPlaced,
      newOrderNumberRef,
    }),
    [alerter, refreshThrottled],
  );
}
