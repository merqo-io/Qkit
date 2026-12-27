"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@merqo/ui/primitives";
import { useAsyncAction } from "@/hooks/use-async-action";
import { goToPay } from "@/lib/go-to-pay";
import { STALE_ORDER_VIEW_HOURS } from "@/lib/orders";
import { getRecentOrdersForBooth, type RecentOrder } from "@/lib/recent-orders";
import type { ArrivalConfirmMethod } from "@/lib/types";
import { confirmArrival, pollOrder } from "../[orderNumber]/status-actions";
import {
  ARRIVAL_AFTER_PAYMENT,
  ASK_STAFF,
  TELL_STAFF,
} from "../[orderNumber]/order-status-copy";

type SavedOrder = RecentOrder & { orderNumber: string; token: string };
type UnpaidOrder = RecentOrder & { token: string };
// Unknown: the booth's method could not be read.
type Method = ArrivalConfirmMethod | "unknown";

type Found = {
  // Still waiting for the customer to arrive.
  waiting: SavedOrder[];
  // Being made.
  started: SavedOrder[];
  // Made and not yet collected.
  ready: SavedOrder[];
  // A waiting order too old to start from here.
  staleWaiting: boolean;
  // Placed on a pay-first booth and not numbered yet, so not paid.
  unpaid: UnpaidOrder[];
  // How many recent orders could not be read.
  unreadable: number;
};

const PAYMENT_WAIT =
  "The booth is checking your payment. Scan the code again after that.";

function isNumbered(order: RecentOrder): order is SavedOrder {
  return Boolean(order.orderNumber && order.token);
}

// Only a counter-scan booth gives its staff a way to check a customer in.
function staffHelp(method: Method) {
  return method === "qr_scan" ? TELL_STAFF : ASK_STAFF;
}

// Reads only: nothing is confirmed until the customer taps, so a link preview
// or a prefetch can never start an order.
async function findOrders(boothId: string): Promise<Found> {
  const saved = getRecentOrdersForBooth(boothId);
  const recentSince = Date.now() - STALE_ORDER_VIEW_HOURS * 60 * 60_000;
  const numbered = saved.filter(isNumbered);
  const polls = await Promise.all(
    numbered.map((o) =>
      pollOrder(boothId, o.orderNumber, o.token, false).catch(() => null),
    ),
  );
  const found: Found = {
    waiting: [],
    started: [],
    ready: [],
    staleWaiting: false,
    unpaid: saved.filter(
      (o): o is UnpaidOrder =>
        !o.orderNumber && Boolean(o.token) && o.placedAt >= recentSince,
    ),
    unreadable: 0,
  };
  numbered.forEach((order, i) => {
    const status = polls[i]?.status;
    const recent = order.placedAt >= recentSince;
    // Otherwise an old entry that no longer reads asks for a retry for ever.
    if (status === undefined) found.unreadable += recent ? 1 : 0;
    else if (status === "completed" || status === "cancelled") return;
    // An order left over from another day must not be started by mistake.
    else if (!recent) found.staleWaiting ||= status === "pending";
    else if (status === "pending") found.waiting.push(order);
    else if (status === "ready") found.ready.push(order);
    else found.started.push(order);
  });
  return found;
}

function orderHref(boothId: string, order: SavedOrder) {
  return `/order/${boothId}/${order.orderNumber}?t=${order.token}`;
}

function numberOf(order: SavedOrder) {
  return `#${order.displayNumber ?? order.orderNumber}`;
}

function OrderLink({ boothId, order }: { boothId: string; order: SavedOrder }) {
  return (
    <Link
      href={orderHref(boothId, order)}
      prefetch={false}
      className="inline-flex min-h-11 items-center justify-center text-base font-medium text-primary underline"
    >
      See order {numberOf(order)}
    </Link>
  );
}

function WaitingOrder({
  boothId,
  method,
  order,
  onStarted,
}: {
  boothId: string;
  method: Method;
  order: SavedOrder;
  onStarted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const { pending, run } = useAsyncAction();

  function confirm() {
    setError(null);
    return run(async () => {
      const res = await confirmArrival(
        boothId,
        order.orderNumber,
        order.token,
      ).catch(() => null);
      if (res?.success) return onStarted();
      if (!res) return setError("Could not reach the booth. Try again.");
      // The action words this for the tap button, which only a tap booth has.
      setError(
        method !== "tap" && res.error === ARRIVAL_AFTER_PAYMENT
          ? PAYMENT_WAIT
          : res.error,
      );
    });
  }

  return (
    <li className="space-y-3 rounded-xl border border-border bg-card p-4">
      <p className="text-center">
        <span className="font-mono text-4xl font-semibold text-primary">
          {numberOf(order)}
        </span>
        <span className="block break-words text-base text-muted-foreground">
          for {order.customerName}
        </span>
      </p>
      <Button
        type="button"
        size="lg"
        className="h-14 w-full rounded-xl text-base font-semibold"
        onClick={confirm}
        disabled={pending}
        aria-label={`I'm here, start order ${numberOf(order)}`}
      >
        {pending ? "Starting…" : "I'm here, start my order"}
      </Button>
      {error && (
        <div role="alert" className="space-y-1 text-center">
          <p className="text-base">{error}</p>
          <p className="text-sm text-muted-foreground">{staffHelp(method)}</p>
        </div>
      )}
      <div className="text-center">
        <OrderLink boothId={boothId} order={order} />
      </div>
    </li>
  );
}

function Message({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children?: React.ReactNode;
}) {
  return (
    <div role="status" className="space-y-3 text-center">
      <h2 className="font-display text-2xl font-semibold">{title}</h2>
      <p className="text-base text-muted-foreground">{detail}</p>
      {children}
    </div>
  );
}

function OrderMessage({
  boothId,
  title,
  detail,
  orders,
}: {
  boothId: string;
  title: string;
  detail: string;
  orders: SavedOrder[];
}) {
  if (orders.length === 0) return null;
  return (
    <Message title={title} detail={detail}>
      <div className="flex flex-col">
        {orders.map((o) => (
          <OrderLink key={o.orderNumber} boothId={boothId} order={o} />
        ))}
      </div>
    </Message>
  );
}

function numbersOf(orders: SavedOrder[]) {
  return orders.map(numberOf).join(", ");
}

function Waiting({
  boothId,
  method,
  orders,
  onStarted,
}: {
  boothId: string;
  method: Method;
  orders: SavedOrder[];
  onStarted: (order: SavedOrder) => void;
}) {
  if (orders.length === 0) return null;
  return (
    <div className="space-y-3">
      <h2 className="font-display text-center text-2xl font-semibold">
        {orders.length === 1
          ? "Start your order"
          : "Which order are you here for?"}
      </h2>
      <ul className="space-y-3">
        {orders.map((order) => (
          <WaitingOrder
            key={order.orderNumber}
            boothId={boothId}
            method={method}
            order={order}
            onStarted={() => onStarted(order)}
          />
        ))}
      </ul>
    </div>
  );
}

function PaymentNeeded({
  boothId,
  orders,
}: {
  boothId: string;
  orders: UnpaidOrder[];
}) {
  if (orders.length === 0) return null;
  return (
    <Message
      title="Pay for your order first"
      detail="We start it after your payment is checked."
    >
      <ul className="space-y-3">
        {orders.map((order) => (
          <li key={order.token} className="space-y-1">
            <p className="break-words text-base">for {order.customerName}</p>
            <Button
              type="button"
              size="lg"
              onClick={() => goToPay(boothId, order.token)}
            >
              Go to payment
            </Button>
          </li>
        ))}
      </ul>
    </Message>
  );
}

function Unreadable({
  method,
  count,
  onRetry,
}: {
  method: Method;
  count: number;
  onRetry: () => void;
}) {
  if (count === 0) return null;
  return (
    <Message
      title={
        count === 1
          ? "Could not check one order"
          : "Could not check some orders"
      }
      detail={staffHelp(method)}
    >
      <Button type="button" size="lg" variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </Message>
  );
}

function NoOrder({ method, stale }: { method: Method; stale: boolean }) {
  // The order page could still start an old order, so a tap booth is not sent
  // back there for one.
  const detail =
    method === "tap" && !stale
      ? "Open your order page and tap “I'm here”."
      : staffHelp(method);
  return <Message title="No order waiting on this phone" detail={detail} />;
}

function isEmpty(found: Found) {
  const { waiting, started, ready, unpaid, unreadable } = found;
  return (
    waiting.length + started.length + ready.length + unpaid.length === 0 &&
    unreadable === 0
  );
}

/** Every recent order this phone saved for the booth, each by its own state. */
export function ArriveCheckIn({
  boothId,
  method,
}: {
  boothId: string;
  method: Method;
}) {
  const [found, setFound] = useState<Found | null>(null);
  const [checkedIn, setCheckedIn] = useState<SavedOrder[]>([]);

  const load = useCallback(() => {
    setFound(null);
    void findOrders(boothId).then(setFound);
  }, [boothId]);

  useEffect(() => {
    // localStorage is browser-only, so this cannot run on the server.
    let live = true;
    void findOrders(boothId).then((result) => {
      if (live) setFound(result);
    });
    return () => {
      live = false;
    };
  }, [boothId]);

  // A check-in made here is reported at the top, whatever a later read says.
  const rest = (orders: SavedOrder[]) =>
    orders.filter(
      (o) => !checkedIn.some((done) => done.orderNumber === o.orderNumber),
    );

  return (
    <>
      <OrderMessage
        boothId={boothId}
        title="You're checked in"
        detail={`The stall knows you are here for order ${numbersOf(checkedIn)}.`}
        orders={checkedIn}
      />
      {found ? (
        <>
          <Waiting
            boothId={boothId}
            method={method}
            orders={rest(found.waiting)}
            onStarted={(order) => setCheckedIn((done) => [...done, order])}
          />
          <PaymentNeeded boothId={boothId} orders={found.unpaid} />
          <OrderMessage
            boothId={boothId}
            title="Your order is ready to collect"
            detail={`Collect order ${numbersOf(rest(found.ready))} at the counter.`}
            orders={rest(found.ready)}
          />
          <OrderMessage
            boothId={boothId}
            title="Your order has started"
            detail={`Order ${numbersOf(rest(found.started))} is under way.`}
            orders={rest(found.started)}
          />
          <Unreadable method={method} count={found.unreadable} onRetry={load} />
          {checkedIn.length === 0 && isEmpty(found) && (
            <NoOrder method={method} stale={found.staleWaiting} />
          )}
        </>
      ) : (
        <p role="status" className="text-center text-muted-foreground">
          Looking for your order…
        </p>
      )}
    </>
  );
}
