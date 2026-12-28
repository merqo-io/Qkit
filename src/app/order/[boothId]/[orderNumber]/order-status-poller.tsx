"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { Button } from "@merqo/ui/primitives";

import { useAsyncAction } from "@/hooks/use-async-action";
import { toast } from "sonner";
import { ConfirmDialog, usePolling } from "@merqo/ui";
import {
  isNotifySupported,
  notifyPermission,
  playReadyChime,
  requestNotifyPermission,
  unlockAudio,
} from "@/lib/order-alerts";
import { noteDisplayNumber } from "@/lib/recent-orders";
import { subscribeToPush } from "@/lib/push/client";
import { savePushSubscription } from "./push-actions";
import { pollOrder, confirmArrival, type OrderPoll } from "./status-actions";
import { elapsedLabel, isTerminal } from "@/lib/orders";
import type {
  ArrivalConfirmMethod,
  CancelReason,
  OrderStatus,
} from "@/lib/types";
import { AlertSheet } from "./alert-sheet";
import { ALERT_COPY, statusCopy } from "./order-status-copy";
import { StageTrack, StatusHeadline, WaitEstimate } from "./order-status-parts";
import { useReadyAlert } from "./use-ready-alert";
import { useReconnect } from "./use-reconnect";

// Poll cadence. The customer status page is poll-only by design: Supabase
// realtime (WebSocket) is unreliable on the devices customers actually use —
// Safari/iOS and in-app webviews (Instagram/WhatsApp/WeChat) flaky-block or
// drop the socket. Order status changes on a minute scale, so a few seconds of
// latency is fine and a poll works everywhere. The vendor dashboard, on
// desktop where latency matters, keeps realtime.
const POLL_MS = 5000;
// The wait estimate moves slowly, so only every third tick asks for it.
const ESTIMATE_MS = 15_000;
// An estimate this many asks out of date is taken off the screen.
const ESTIMATE_FAILURES_SHOWN = 3;

interface Props {
  boothId: string;
  orderNumber: string;
  // Shown in copy; may differ from orderNumber under daily-reset display.
  displayNumber: string;
  token: string;
  initialStatus: OrderStatus;
  boothName: string;
  // ISO created_at, for the "placed N min ago" stamp
  placedAt: string;
  // True while this order still expects payment and the vendor hasn't
  // confirmed receiving it yet — kitchen status and payment status advance
  // independently, so "preparing"/"ready" can be true before payment is.
  // On this page that always means the customer has sent their payment and
  // the stall is checking it: a still-unpaid order is shown /pay instead.
  awaitingPayment: boolean;
  // The customer has told the stall they paid (confirmed by the stall or
  // not). Changes what a cancelled order says about their money.
  paymentSent: boolean;
  // Why a cancelled order was cancelled; the page re-renders with it when a
  // poll sees the status flip to cancelled.
  cancelReason?: CancelReason | null;
  // Whether this booth waits for the customer's own "I'm here" tap. A
  // 'pending' order can also mean the vendor hasn't accepted it yet (no
  // printer connected, 0086) — that case shows no self-start button.
  requiresArrivalConfirm: boolean;
  // 'qr_scan' takes the tap away: the customer scans a poster at the counter.
  arrivalMethod?: ArrivalConfirmMethod | "unknown";
  // Server-built pieces: the Telegram row of the alert sheet, and the pickup
  // QR that takes the alert pill's place once the order is ready.
  telegramRow?: ReactNode;
  // Whether Telegram is connected for this order, for the alert pill's label.
  telegramConnected?: boolean;
  pickupSlot?: ReactNode;
  // The booth uses pickup scan, so a ready order shows a QR rather than the
  // counter line. Lets the poller hold the QR's space while the server catches up.
  pickupScan?: boolean;
}

// Same footprint as the server-built pickup QR, so the page does not jump when
// the refreshed server slot replaces it, and it says nothing in the meantime.
function PickupPlaceholder() {
  return (
    <div
      aria-hidden="true"
      data-testid="pickup-placeholder"
      className="h-[244px]"
    />
  );
}

function ReadySlot({
  pickupScan,
  serverStatus,
  pickupSlot,
}: {
  pickupScan: boolean | undefined;
  serverStatus: OrderStatus;
  pickupSlot: ReactNode;
}) {
  const serverStillShowsOldSlot = pickupScan && serverStatus !== "ready";
  return serverStillShowsOldSlot ? <PickupPlaceholder /> : pickupSlot;
}

// Starting cannot be undone by the customer and may mean food that melts, so a
// pocket press or an early tap gets a second question first.
function ArrivalButton({
  confirming,
  onConfirm,
}: {
  confirming: boolean;
  onConfirm: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button
        type="button"
        size="lg"
        className="h-14 w-full rounded-xl text-base font-semibold"
        onClick={() => setAsking(true)}
        disabled={confirming}
      >
        {confirming ? "Starting…" : "I'm here, start my order"}
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Are you at the counter?"
        description="Say yes only if you are there now. This tells the stall to go ahead, and you can't undo it."
        confirmLabel="Yes, I'm here"
        cancelLabel="Not yet"
        onConfirm={onConfirm}
      />
    </>
  );
}

// Only a booth known to be on 'tap' gets the button: at a scan booth the
// poster at the counter is the way in.
function ArrivalAction({
  offered,
  method,
  ...button
}: {
  offered: boolean;
  method: ArrivalConfirmMethod | "unknown";
  confirming: boolean;
  onConfirm: () => Promise<void>;
}) {
  return offered && method === "tap" ? <ArrivalButton {...button} /> : null;
}

export function OrderStatusPoller({
  boothId,
  orderNumber,
  displayNumber,
  token,
  initialStatus,
  boothName,
  placedAt,
  awaitingPayment,
  paymentSent,
  cancelReason,
  requiresArrivalConfirm,
  arrivalMethod = "tap",
  telegramRow,
  telegramConnected,
  pickupSlot,
  pickupScan,
}: Props) {
  const router = useRouter();
  const [status, setStatus] = useState<OrderStatus>(initialStatus);
  const [misses, setMisses] = useState(0);
  // The phone's own network flag, read after mount so the server and first
  // client render agree. Only a notice: the last known status stays on screen.
  const [offline, setOffline] = useState(false);
  // Set by the first poll that succeeds, never during render, so the server
  // and the browser cannot disagree about the time.
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  // null = nothing to show at all (order not found — shouldn't happen once
  // mounted, but poll-only pages must tolerate a transient blip). Otherwise
  // seconds may itself be null (not enough recent history) while ordersAhead
  // is still known — the queue-position fallback covers that case instead of
  // showing nothing. Refreshed by the poll every ESTIMATE_MS; the last one stays between.
  const [wait, setWait] = useState<{
    seconds: number | null;
    ordersAhead: number;
  } | null>(null);
  // null until known (avoids SSR/hydration mismatch); "default" = can ask.
  const [permission, setPermission] = useState<NotificationPermission | null>(
    null,
  );
  // Alerts armed on this page: audio unlocked, and notifications requested where
  // supported. Tracked separately so iOS Safari (no Notification API) can still
  // arm sound + title-flash.
  const [armed, setArmed] = useState(false);
  const [requesting, setRequesting] = useState(false);
  // Client-only clock for the "placed N min ago" stamp. Kept bespoke rather than
  // useNow(): that seeds Date.now() in its initializer, which on this SSR'd page
  // would differ between server and client render (hydration mismatch). Starting
  // null and setting it in an effect makes the server and first client render
  // agree. Ticks each 30s (matches the minute-granular label); stops once the
  // order is terminal — a finished order's stamp no longer changes.
  const [nowMs, setNowMs] = useState<number | null>(null);

  const { pending: confirming, run: runConfirmArrival } = useAsyncAction();
  // When the estimate on screen was asked for; null makes the next poll ask.
  const estimatedAt = useRef<number | null>(null);
  const failedEstimates = useRef(0);

  // Cleared on leaving rather than on returning: usePolling ticks the moment
  // the tab is back, possibly before a listener added here would run.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") estimatedAt.current = null;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  function onConfirmArrival() {
    return runConfirmArrival(async () => {
      const res = await confirmArrival(boothId, orderNumber, token);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      estimatedAt.current = null;
      setStatus("preparing");
    });
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock is only readable after mount
    setPermission(notifyPermission());
    setOffline(!navigator.onLine);
    const goOffline = () => setOffline(true);
    window.addEventListener("offline", goOffline);
    return () => window.removeEventListener("offline", goOffline);
  }, []);

  // usePolling ticks once on mount, which is when the clock first becomes
  // readable, and rests while the tab is hidden.
  usePolling(() => setNowMs(Date.now()), {
    intervalMs: 30_000,
    enabled: !isTerminal(status),
  });

  // Web push reaches the customer with the phone locked, where the poll and
  // the page's own popup cannot. Best-effort and silent: without it the page
  // still chimes and pops up while open.
  const enablePush = useCallback(async () => {
    try {
      const sub = await subscribeToPush();
      if (sub) await savePushSubscription(boothId, orderNumber, token, sub);
    } catch {
      // Push is an extra; the opt-in has already armed the page's own alerts.
    }
  }, [boothId, orderNumber, token]);

  // Permission granted on an earlier visit hides the opt-in, so subscribe here.
  const waitingForReady = status !== "ready" && !isTerminal(status);
  useEffect(() => {
    if (permission === "granted" && waitingForReady) void enablePush();
  }, [permission, waitingForReady, enablePush]);

  async function onEnableAlerts() {
    setRequesting(true);
    // Unlock audio on this gesture (the only reliable moment on mobile), then
    // request notification permission where the API exists.
    unlockAudio();
    if (isNotifySupported()) {
      const result = await requestNotifyPermission();
      setPermission(result);
    }
    setArmed(true);
    setRequesting(false);
    // A confirming chime proves to the customer that sound is now on.
    void playReadyChime();
  }

  // Poll the status until it reaches a terminal state. Works on every browser
  // (no WebSocket dependency); the shared hook pauses while backgrounded and
  // refreshes the instant the tab returns.
  const poll = useCallback(async () => {
    const askedAt = Date.now();
    // Half a tick of slack, so timer jitter cannot push the ask to the next one.
    const due =
      estimatedAt.current === null ||
      askedAt - estimatedAt.current >= ESTIMATE_MS - POLL_MS / 2;
    if (due) estimatedAt.current = askedAt;
    let result: OrderPoll | null;
    try {
      result = await pollOrder(boothId, orderNumber, token, due);
    } catch {
      result = null;
    }
    // No status back, whether the request failed or the server could not
    // answer: what is on screen may be out of date.
    if (!result) {
      // Nothing arrived, so the next tick asks for the estimate again.
      if (due) estimatedAt.current = null;
      setMisses((n) => n + 1);
      return;
    }
    setMisses(0);
    setOffline(false);
    setLastCheckedAt(Date.now());
    if (result.status !== status) {
      if (!due) estimatedAt.current = null;
      setStatus(result.status);
      // Pickup QR and completed-order content are rendered by the parent server page.
      router.refresh();
    }
    // With a good status, a failed estimate waits its normal turn.
    if (!due) return;
    if (result.wait) {
      failedEstimates.current = 0;
      setWait(result.wait);
    } else if (++failedEstimates.current >= ESTIMATE_FAILURES_SHOWN) {
      setWait(null);
    }
  }, [boothId, orderNumber, token, status, router]);
  usePolling(poll, { intervalMs: POLL_MS, enabled: !isTerminal(status) });

  useReconnect(() => {
    setOffline(false);
    void poll();
  }, !isTerminal(status));

  useReadyAlert(status, boothName, displayNumber);

  // The recent-orders list on the menu page is written before this page knows
  // the number it will show, so tell it once the number is on screen. The
  // token lets it number an order that was recorded before it was paid.
  useEffect(() => {
    noteDisplayNumber(boothId, orderNumber, displayNumber, token);
  }, [boothId, orderNumber, displayNumber, token]);

  const cancelled = status === "cancelled";
  const ready = status === "ready";
  const elapsed =
    nowMs !== null && nowMs !== undefined
      ? elapsedLabel(nowMs - Date.parse(placedAt))
      : null;

  const waiting = !ready && !isTerminal(status);

  // A pending order at a booth that waits for the customer needs their tap to
  // start; a pending order waiting on the vendor's own accept (no printer,
  // 0086) has nothing for the customer to do.
  const needsArrival = status === "pending" && requiresArrivalConfirm;
  const copy = statusCopy(status, {
    needsArrival,
    awaitingPayment,
    paymentSent,
    cancelReason,
    arrivalMethod,
  });

  return (
    <div className="space-y-6 px-6 py-7 text-center">
      {!cancelled && <StageTrack status={status} />}

      <StatusHeadline
        status={status}
        copy={copy}
        misses={misses}
        lastCheckedAt={lastCheckedAt}
        offline={offline}
      />

      <ArrivalAction
        offered={needsArrival && !awaitingPayment}
        method={arrivalMethod}
        confirming={confirming}
        onConfirm={onConfirmArrival}
      />

      {waiting && !needsArrival && (
        <WaitEstimate wait={wait} hideQueue={status === "preparing"} />
      )}

      {waiting && (
        <div className="space-y-3">
          <AlertSheet
            armed={armed}
            permission={permission}
            requesting={requesting}
            onEnable={onEnableAlerts}
            telegramRow={telegramRow}
            telegramConnected={telegramConnected}
          />
          {/* Says what will happen, not just what to remember: at NCS every
              customer came back to the counter to ask whether theirs was
              ready, because nothing told them the page changes by itself. */}
          <p className="text-base font-medium text-muted-foreground">
            {ALERT_COPY.keepOpen}
          </p>
        </div>
      )}

      {ready && (
        <ReadySlot
          pickupScan={pickupScan}
          serverStatus={initialStatus}
          pickupSlot={pickupSlot}
        />
      )}

      {/* A finished order's header already stamps when it was placed (see
          PastOrderStamp in page.tsx); saying it twice reads as two times. */}
      {!isTerminal(status) && elapsed && (
        <p className="text-sm text-muted-foreground">Placed {elapsed}</p>
      )}
    </div>
  );
}
