"use client";

import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  cn,
} from "@merqo/ui/primitives";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import QRCode from "react-qr-code";
import { QrCode, Volume2, X } from "lucide-react";

import { orderPath } from "@/lib/booth/code";
import { splitTrailingDigit } from "@/lib/orders";
import { ScreenSizeControl, usePolling } from "@merqo/ui";
import { playReadyChime, unlockAudio } from "@/lib/order-alerts";
import { getBoothQueueDisplay, type QueueDisplayOrder } from "./actions";
import type { OrderStatus } from "@/lib/types";

const POLL_MS = 5000;
// Failed refreshes in a row before the screen admits it may be out of date: one
// dropped request on booth wifi is not worth a warning.
const STALE_AFTER_FAILURES = 3;
// A request on a dead link can hang instead of failing, and usePolling starts
// no new tick while one is pending.
const REFRESH_TIMEOUT_MS = 10_000;

const UPDATED_AT = new Intl.DateTimeFormat("en-SG", {
  timeZone: "Asia/Singapore",
  hour: "numeric",
  minute: "2-digit",
});
// How long a ready order stays "fresh" — solid fill, full brightness — before
// settling into the steady, muted ready-tile style. A rough proxy for "is
// this order still hot", not literal food temperature: a vendor's own sense
// of how long is too long to sit uncollected sets the real number, so this
// is a starting point, not measured against anything.
const FRESH_MS = 5 * 60 * 1000;
// How long a freshly-ready tile keeps its one-time "stamped" entrance
// (tilted, fade-rise) — separate from FRESH_MS above, which controls how
// long the solid-fill look itself persists.
const FLASH_MS = 3500;
const CONTROLS_IDLE_MS = 5000;
const ACTIVITY_EVENTS = ["mousemove", "pointerdown", "keydown", "focusin"];

// Absence means hidden: the QR is a kick-off overlay, not a standing column.
// The old qrHidden key is deliberately ignored so a vendor who once hid the
// old column does not inherit a stale value with inverted meaning.
function qrOverlayKey(boothId: string): string {
  return `qkit.display.qrOverlay.${boothId}`;
}

function readQrOpen(boothId: string): boolean {
  try {
    return window.localStorage.getItem(qrOverlayKey(boothId)) === "1";
  } catch {
    return false;
  }
}

/** The queue, or null when it could not be read in time. */
async function refreshQueue(
  boothId: string,
): Promise<QueueDisplayOrder[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      getBoothQueueDisplay(boothId),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), REFRESH_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function writeQrOpen(boothId: string, open: boolean): void {
  try {
    if (open) window.localStorage.setItem(qrOverlayKey(boothId), "1");
    else window.localStorage.removeItem(qrOverlayKey(boothId));
  } catch {
    return;
  }
}

// This is a TV screen — no scrolling — so each column caps how many tiles it
// ever renders rather than overflowing off the bottom. Fixed numbers, not
// measured against the real viewport (no ResizeObserver): simple, predictable,
// easy to bump later if a vendor's screen visibly fits more or fewer. Ready
// tiles are bigger than Preparing tiles, so its cap is lower.
const MAX_VISIBLE_PREPARING = 12;
const MAX_VISIBLE_READY = 8;

function TileName({ name }: { name?: string }) {
  if (!name) return null;
  return (
    <span className="mt-1 max-w-full truncate font-sans text-sm font-medium opacity-70 sm:text-base">
      {name}
    </span>
  );
}

interface Props {
  boothId: string;
  boothName: string;
  initialOrders: QueueDisplayOrder[];
  code: string;
}

/**
 * Public TV/second-screen queue display for one booth. Polls (no realtime —
 * see ./actions.ts). A ready order is "fresh" for FRESH_MS (solid fill, full
 * brightness) then settles into a muted, tinted look — a proxy for how long
 * it's been sitting uncollected, so a glance at the Ready column tells a
 * customer or vendor which numbers are still hot versus been up a while.
 * The moment an order first goes ready it also gets a brief one-time
 * "stamped" entrance (tilted -rotate-3, fade-rise — the same reveal the
 * customer's own order-status page uses for its "Ready" stamp,
 * ../[orderNumber]/order-status-poller.tsx), plus an optional chime once the
 * vendor has tapped "Enable sound" (Web Audio needs a user gesture to unlock
 * — see ./README.md).
 */
export function QueueDisplay({
  boothId,
  boothName,
  initialOrders,
  code,
}: Props) {
  // The origin only exists on the client; the server snapshot keeps hydration stable.
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => null,
  );
  const orderUrl = origin ? `${origin}${orderPath(code)}` : null;
  const [orders, setOrders] = useState(initialOrders);
  const [soundEnabled, setSoundEnabled] = useState(false);
  // Set to the last good refresh time once the connection counts as lost.
  const [staleSince, setStaleSince] = useState<number | null>(null);
  const failuresRef = useRef(0);
  const lastSuccessRef = useRef<number | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [qrOpen, setQrOpen] = useState(false);
  const qrOpenRef = useRef(false);
  // Every order number this screen has ever seen. Only grows, so a number
  // that drops off and comes back is not mistaken for a new order.
  const seenRef = useRef(new Set(initialOrders.map((o) => o.orderNumber)));
  // Bumped on each open. A poll that began under an older value, or before the
  // overlay opened, says nothing about orders placed after it opened.
  const openGenRef = useRef(0);
  // The first poll that began after opening only sets the baseline (it may
  // contain orders that arrived between the last poll and the open); only a
  // later poll can dismiss.
  const armedRef = useRef(false);
  const showQrButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  // When each currently-ready order first became ready. State, not a ref —
  // render must stay pure (no reading refs or calling Date.now() there), so
  // both this and nowMs below are only ever written from effects/handlers.
  const [readyAt, setReadyAt] = useState<Map<string, number>>(new Map());
  // A clock tick for freshness math. Seeded null (not Date.now() at render
  // time — same SSR-hydration-mismatch reasoning as the sibling status
  // page's own nowMs, order-status-poller.tsx), set on mount, then ticks
  // often enough to keep the fresh/aged cutoff reasonably current between
  // polls.
  const [nowMs, setNowMs] = useState<number | null>(null);
  const prevStatusRef = useRef(
    new Map<string, OrderStatus>(
      initialOrders.map((o) => [o.orderNumber, o.status]),
    ),
  );

  useEffect(() => {
    let idle: ReturnType<typeof setTimeout>;
    const wake = () => {
      setControlsVisible(true);
      clearTimeout(idle);
      idle = setTimeout(() => setControlsVisible(false), CONTROLS_IDLE_MS);
    };
    wake();
    for (const e of ACTIVITY_EVENTS) window.addEventListener(e, wake);
    return () => {
      clearTimeout(idle);
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, wake);
    };
  }, []);

  useEffect(() => {
    const open = readQrOpen(boothId);
    qrOpenRef.current = open;
    if (open) {
      openGenRef.current += 1;
      armedRef.current = false;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- storage is only readable after mount
    setQrOpen(open);
  }, [boothId]);

  function setQrVisible(open: boolean) {
    qrOpenRef.current = open;
    armedRef.current = false;
    if (open) openGenRef.current += 1;
    setQrOpen(open);
    writeQrOpen(boothId, open);
  }

  useEffect(() => {
    if (qrOpen) closeButtonRef.current?.focus();
    else if (wasOpenRef.current) showQrButtonRef.current?.focus();
    wasOpenRef.current = qrOpen;
  }, [qrOpen]);

  useEffect(() => {
    if (!qrOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      qrOpenRef.current = false;
      armedRef.current = false;
      setQrOpen(false);
      writeQrOpen(boothId, false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [qrOpen, boothId]);

  // usePolling ticks once on mount, which is when the clock first becomes
  // readable, and rests while the tab is hidden.
  usePolling(() => setNowMs(Date.now()), { intervalMs: 30_000, enabled: true });

  // The server-rendered queue is as fresh as the page load.
  useEffect(() => {
    lastSuccessRef.current ??= Date.now();
  }, []);

  async function tick() {
    const startedGen = openGenRef.current;
    const startedOpen = qrOpenRef.current;
    // A failed read keeps showing the last good state.
    const next = await refreshQueue(boothId);
    if (!next) {
      failuresRef.current += 1;
      if (failuresRef.current >= STALE_AFTER_FAILURES)
        setStaleSince(lastSuccessRef.current);
      return;
    }
    failuresRef.current = 0;
    lastSuccessRef.current = Date.now();
    setStaleSince(null);

    const prev = prevStatusRef.current;
    const newlyReady = next.filter(
      (o) => o.status === "ready" && prev.get(o.orderNumber) !== "ready",
    );
    const sinceOpen =
      startedOpen && qrOpenRef.current && startedGen === openGenRef.current;
    if (sinceOpen) {
      if (!armedRef.current) armedRef.current = true;
      else if (next.some((o) => !seenRef.current.has(o.orderNumber))) {
        setQrVisible(false);
      }
    }
    for (const o of next) seenRef.current.add(o.orderNumber);
    prevStatusRef.current = new Map(next.map((o) => [o.orderNumber, o.status]));

    const nextReadyIds = new Set(
      next.filter((o) => o.status === "ready").map((o) => o.orderNumber),
    );
    const now = Date.now();
    setReadyAt((cur) => {
      const updated = new Map(cur);
      for (const orderNumber of updated.keys()) {
        if (!nextReadyIds.has(orderNumber)) updated.delete(orderNumber);
      }
      for (const o of newlyReady) updated.set(o.orderNumber, now);
      return updated;
    });

    setOrders(next);
    if (newlyReady.length > 0 && soundEnabled) void playReadyChime();
  }

  usePolling(tick, { intervalMs: POLL_MS, enabled: true });

  const preparing = orders.filter((o) => o.status !== "ready");
  const ready = orders.filter((o) => o.status === "ready");

  const visiblePreparing = preparing.slice(0, MAX_VISIBLE_PREPARING);
  const hiddenPreparingCount = preparing.length - visiblePreparing.length;

  function ageMs(orderNumber: string): number {
    const at = readyAt.get(orderNumber);
    return at === undefined || nowMs === null ? Infinity : nowMs - at;
  }

  // Server order, most recently readied first (./actions.ts), so the cap
  // only ever drops the oldest. Freshness is a look, never a reorder: a tile
  // pulled forward while fresh would jump back once it aged.
  const visibleReady = ready.slice(0, MAX_VISIBLE_READY);
  const hiddenReadyCount = ready.length - visibleReady.length;

  const nothingYet = preparing.length === 0 && ready.length === 0;

  return (
    <div className="dark flex h-screen flex-col overflow-hidden bg-background px-8 pt-8 text-foreground sm:px-12">
      <div inert={qrOpen} className="flex min-h-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-4">
          <h1 className="font-display text-3xl font-semibold sm:text-4xl">
            {boothName}
          </h1>
          <div
            data-controls-visible={controlsVisible}
            className={cn(
              "flex shrink-0 items-center gap-3 motion-safe:transition-opacity motion-safe:duration-500",
              controlsVisible ? "opacity-100" : "opacity-0",
            )}
          >
            <ScreenSizeControl
              storageKey="qkit:scale:display"
              defaultScale={0.85}
            />
            <Button
              ref={showQrButtonRef}
              type="button"
              variant="outline"
              onClick={() => setQrVisible(true)}
              className="min-h-11 shrink-0 text-muted-foreground"
            >
              <QrCode className="size-4" />
              Show QR
            </Button>
            {!soundEnabled && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  unlockAudio();
                  setSoundEnabled(true);
                }}
                className="min-h-11 shrink-0 text-muted-foreground"
              >
                <Volume2 className="size-4" />
                Enable sound
              </Button>
            )}
          </div>
        </header>

        {staleSince !== null && (
          <Alert variant="destructive" className="mt-4 shrink-0">
            <AlertTitle className="line-clamp-none text-2xl">
              Reconnecting. Orders may be out of date.
            </AlertTitle>
            <AlertDescription className="text-lg">
              Last updated {UPDATED_AT.format(staleSince)}
            </AlertDescription>
          </Alert>
        )}

        <div className="perforation my-6 shrink-0" />

        {nothingYet ? (
          <div className="flex min-h-0 flex-1 items-center justify-center text-center">
            <p className="font-display text-4xl font-semibold sm:text-5xl 2xl:text-6xl">
              Orders will appear here
            </p>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-8 max-sm:grid-rows-[minmax(0,1fr)_minmax(0,1fr)] sm:grid-cols-[1fr_2fr] sm:gap-0">
            <section className="flex min-h-0 flex-col">
              <h2 className="mb-4 shrink-0 text-2xl font-semibold uppercase tracking-[0.14em] text-muted-foreground sm:text-4xl 2xl:text-5xl">
                Preparing
              </h2>
              {preparing.length === 0 ? (
                <div className="flex flex-1 items-center justify-center text-center">
                  <p className="text-2xl text-muted-foreground sm:text-3xl">
                    None yet
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex min-h-0 max-sm:flex-1 flex-wrap content-start gap-4 overflow-y-auto sm:overflow-hidden">
                    {visiblePreparing.map((o) => {
                      const { lead, last } = splitTrailingDigit(
                        o.displayNumber,
                      );
                      return (
                        <div
                          key={o.orderNumber}
                          data-tile="preparing"
                          className="flex min-h-24 min-w-24 max-w-36 flex-col items-center justify-center rounded-2xl border border-border bg-card px-3 py-2 sm:min-h-28 sm:min-w-28"
                        >
                          <span className="font-mono text-3xl font-bold sm:text-4xl">
                            {lead}
                            {/* Emphasized: a physical pickup-shelf-slot system
                              (bubble-tea-chain style) keys off this digit. */}
                            <span className="underline decoration-4 underline-offset-4">
                              {last}
                            </span>
                          </span>
                          <TileName name={o.displayName} />
                        </div>
                      );
                    })}
                  </div>
                  {hiddenPreparingCount > 0 && (
                    <p className="mt-3 shrink-0 border-t border-dashed border-border pt-2 text-sm text-muted-foreground">
                      +{hiddenPreparingCount} more preparing
                    </p>
                  )}
                </>
              )}
            </section>

            <section className="flex min-h-0 flex-col sm:border-l sm:border-dashed sm:border-border sm:pl-8">
              <h2 className="mb-4 shrink-0 text-2xl font-semibold uppercase tracking-[0.14em] text-primary sm:text-4xl 2xl:text-5xl">
                Ready for pickup
              </h2>
              {ready.length === 0 ? (
                <div className="flex flex-1 items-center justify-center text-center">
                  <p className="text-2xl text-muted-foreground sm:text-3xl">
                    None yet
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex min-h-0 max-sm:flex-1 flex-wrap content-start gap-6 overflow-y-auto sm:overflow-hidden">
                    {visibleReady.map((o) => {
                      const age = ageMs(o.orderNumber);
                      const fresh = age < FRESH_MS;
                      const flashing = age < FLASH_MS;
                      const { lead, last } = splitTrailingDigit(
                        o.displayNumber,
                      );
                      return (
                        <div
                          key={o.orderNumber}
                          data-tile="ready"
                          className={cn(
                            "flex min-h-32 min-w-32 max-w-56 flex-col items-center justify-center rounded-2xl border-[3px] border-primary px-4 py-2 transition-colors duration-700 sm:min-h-40 sm:min-w-40",
                            fresh
                              ? "bg-primary text-primary-foreground shadow-lg"
                              : "bg-primary/10 text-primary",
                            flashing && "fade-rise -rotate-3",
                          )}
                        >
                          <span className="font-mono text-5xl font-bold sm:text-6xl">
                            {lead}
                            {/* Emphasized: a physical pickup-shelf-slot system
                              (bubble-tea-chain style) keys off this digit. */}
                            <span className="underline decoration-4 underline-offset-4">
                              {last}
                            </span>
                          </span>
                          <TileName name={o.displayName} />
                        </div>
                      );
                    })}
                  </div>
                  {hiddenReadyCount > 0 && (
                    <p className="mt-3 shrink-0 border-t border-dashed border-border pt-2 text-sm text-muted-foreground">
                      +{hiddenReadyCount} more ready
                    </p>
                  )}
                </>
              )}
            </section>
          </div>
        )}

        <footer className="shrink-0 border-t border-dashed border-border py-3 text-center text-lg text-muted-foreground sm:text-xl">
          Number up? Check your phone, then collect.
        </footer>
      </div>

      {qrOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Order from your phone"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-background px-8 text-center"
        >
          <Button
            ref={closeButtonRef}
            type="button"
            variant="outline"
            onClick={() => setQrVisible(false)}
            data-controls-visible={controlsVisible}
            className={cn(
              "absolute right-8 top-8 min-h-11 min-w-11 text-muted-foreground motion-safe:transition-opacity motion-safe:duration-500",
              controlsVisible ? "opacity-100" : "opacity-0",
            )}
          >
            <X className="size-4" />
            Close
          </Button>
          <p className="font-display text-3xl font-semibold sm:text-4xl">
            {boothName}
          </p>
          <h2 className="font-display text-5xl font-semibold text-primary sm:text-6xl">
            Order here
          </h2>
          <div className="rounded-3xl bg-paper p-6">
            {orderUrl ? (
              <QRCode
                value={orderUrl}
                level="M"
                size={512}
                title="Ordering QR code"
                className="size-64 sm:size-80 2xl:size-[28rem]"
                style={{ height: "auto", width: undefined }}
              />
            ) : (
              <div className="size-64 sm:size-80 2xl:size-[28rem]" />
            )}
          </div>
          <p className="max-w-2xl text-xl text-muted-foreground sm:text-2xl">
            Scan to order and pay on your phone. Then keep an eye on this
            screen: your number shows here when it&apos;s ready.
          </p>
        </div>
      )}
    </div>
  );
}
