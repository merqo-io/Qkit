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
  TELL_STAFF,
} from "../[orderNumber]/order-status-copy";

type SavedOrder = RecentOrder & { orderNumber: string; token: string };

type Found = {
  // Still waiting for the customer to arrive.
  waiting: SavedOrder[];
  // Already moved past the wait.
  started: SavedOrder[];
  // Placed on a pay-first booth and not numbered yet, so not paid.
  unpaidToken: string | null;
  // At least one saved order could not be read.
  unreadable: boolean;
};

const PAYMENT_WAIT =
  "The booth is checking your payment. Scan the code again after that.";

function isNumbered(order: RecentOrder): order is SavedOrder {
  return Boolean(order.orderNumber && order.token);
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
    unpaidToken:
      saved.find((o) => !o.orderNumber && o.placedAt >= recentSince)?.token ??
      null,
    unreadable: false,
  };
  numbered.forEach((order, i) => {
    const status = polls[i]?.status;
    if (status === undefined) found.unreadable = true;
    else if (status === "pending") found.waiting.push(order);
    else if (
      status !== "completed" &&
      status !== "cancelled" &&
      order.placedAt >= recentSince
    )
      found.started.push(order);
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
  method: ArrivalConfirmMethod;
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
      // The action words this for the tap button, which a scan booth has not.
      setError(
        method === "qr_scan" && res.error === ARRIVAL_AFTER_PAYMENT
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
          <p className="text-sm text-muted-foreground">{TELL_STAFF}</p>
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
      <h1 className="font-display text-2xl font-semibold">{title}</h1>
      <p className="text-base text-muted-foreground">{detail}</p>
      {children}
    </div>
  );
}

function NothingWaiting({
  boothId,
  method,
  found,
  onRetry,
}: {
  boothId: string;
  method: ArrivalConfirmMethod;
  found: Found;
  onRetry: () => void;
}) {
  const fallback =
    method === "qr_scan"
      ? TELL_STAFF
      : "Open your order page and tap “I'm here”.";
  if (found.started.length > 0)
    return (
      <Message
        title="Your order has started"
        detail="There is nothing else to do."
      >
        <div className="flex flex-col">
          {found.started.map((o) => (
            <OrderLink key={o.orderNumber} boothId={boothId} order={o} />
          ))}
        </div>
      </Message>
    );
  if (found.unreadable)
    return (
      <Message title="Could not check your order" detail={fallback}>
        <Button type="button" size="lg" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      </Message>
    );
  const token = found.unpaidToken;
  if (token)
    return (
      <Message
        title="Pay for your order first"
        detail="We start it after your payment is checked."
      >
        <Button type="button" size="lg" onClick={() => goToPay(boothId, token)}>
          Go to payment
        </Button>
      </Message>
    );
  return <Message title="No order waiting on this phone" detail={fallback} />;
}

/** The orders this phone saved for the booth, and the button that starts one. */
export function ArriveCheckIn({
  boothId,
  method,
}: {
  boothId: string;
  method: ArrivalConfirmMethod;
}) {
  const [found, setFound] = useState<Found | null>(null);
  const [checkedIn, setCheckedIn] = useState<SavedOrder | null>(null);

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

  if (checkedIn)
    return (
      <Message
        title="You're checked in"
        detail={`The stall knows you are here for order ${numberOf(checkedIn)}.`}
      >
        <OrderLink boothId={boothId} order={checkedIn} />
      </Message>
    );
  if (!found)
    return (
      <p role="status" className="text-center text-muted-foreground">
        Looking for your order…
      </p>
    );
  if (found.waiting.length === 0)
    return (
      <NothingWaiting
        boothId={boothId}
        method={method}
        found={found}
        onRetry={load}
      />
    );
  return (
    <>
      <h1 className="font-display text-center text-2xl font-semibold">
        {found.waiting.length === 1
          ? "Start your order"
          : "Which order are you here for?"}
      </h1>
      <ul className="space-y-3">
        {found.waiting.map((order) => (
          <WaitingOrder
            key={order.orderNumber}
            boothId={boothId}
            method={method}
            order={order}
            onStarted={() => setCheckedIn(order)}
          />
        ))}
      </ul>
    </>
  );
}
