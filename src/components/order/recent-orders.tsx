"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { goToPay } from "@/lib/go-to-pay";
import { Button } from "@merqo/ui/primitives";
import { ChevronDown, ChevronUp, ReceiptText } from "lucide-react";
import { getRecentOrdersForBooth, type RecentOrder } from "@/lib/recent-orders";
import { sgtStartOfDayIso } from "@/lib/tz";

interface Props {
  boothId: string;
}

// Show this many before the "Show all" toggle — the list is capped at 10, so
// this only collapses the longer tail.
const COLLAPSED = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

const TIME_FORMAT = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Singapore",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore",
  day: "numeric",
  month: "short",
});

// Daily order numbers reset each service day, so the day is what tells a
// customer today's #003 from yesterday's. Entries without a usable placedAt
// yield no label rather than a wrong one.
function placedLabel(placedAt: unknown, now: number): string | null {
  if (typeof placedAt !== "number" || !Number.isFinite(placedAt)) return null;
  const when = new Date(placedAt);
  if (Number.isNaN(when.getTime())) return null;
  const time = TIME_FORMAT.format(when).replace(/\s/g, " ").toLowerCase();
  const todayStart = Date.parse(sgtStartOfDayIso(new Date(now)));
  if (placedAt >= todayStart) return `Today, ${time}`;
  if (placedAt >= todayStart - DAY_MS) return `Yesterday, ${time}`;
  return `${DATE_FORMAT.format(when)}, ${time}`;
}

export function RecentOrders({ boothId }: Props) {
  // Read after mount only — localStorage is unavailable during SSR and would
  // otherwise cause a hydration mismatch.
  const [orders, setOrders] = useState<RecentOrder[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [now, setNow] = useState(0);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is browser-only, so this read cannot run on the server
    setOrders(getRecentOrdersForBooth(boothId));
    setNow(Date.now());
  }, [boothId]);

  if (!orders || orders.length === 0) return null;

  const visible = showAll ? orders : orders.slice(0, COLLAPSED);
  const hidden = orders.length - visible.length;

  return (
    <section className="mb-7 rounded-xl border border-border bg-card p-4">
      <h2 className="mb-2.5 flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        <ReceiptText className="size-3.5" />
        Your orders here
      </h2>
      <ul className="space-y-1.5">
        {visible.map((o) => {
          const tokenQuery = o.token ? `?t=${o.token}` : "";
          // An order that pays first has no number until it is paid. Its pay
          // step sends a numbered order on to its status page and says when an
          // unpaid one has expired.
          const href = o.orderNumber
            ? `/order/${boothId}/${o.orderNumber}${tokenQuery}`
            : `/order/${boothId}/pay${tokenQuery}`;
          const label = o.displayNumber ?? o.orderNumber;
          const placed = placedLabel(o.placedAt, now);
          return (
            <li key={o.orderNumber ?? o.token}>
              <Link
                href={href}
                prefetch={false}
                onClick={
                  o.orderNumber || !o.token
                    ? undefined
                    : (e) => {
                        if (
                          e.button !== 0 ||
                          e.metaKey ||
                          e.ctrlKey ||
                          e.shiftKey ||
                          e.altKey
                        )
                          return;
                        e.preventDefault();
                        goToPay(boothId, o.token!);
                      }
                }
                className="group flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2 text-base transition-colors hover:border-primary/50"
              >
                <span className="truncate">
                  {label ? (
                    <span className="font-mono font-semibold text-primary">
                      #{label}
                    </span>
                  ) : (
                    <span className="font-semibold text-primary">
                      New order
                    </span>
                  )}{" "}
                  <span className="text-muted-foreground">
                    for {o.customerName}
                  </span>
                  {placed && (
                    <span className="block text-sm text-muted-foreground">
                      {placed}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-sm font-medium text-muted-foreground underline-offset-4 group-hover:underline">
                  Track →
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {(hidden > 0 || showAll) && orders.length > COLLAPSED && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => setShowAll((v) => !v)}
          className="mt-1 min-h-11 w-full text-muted-foreground hover:text-primary"
        >
          {showAll ? (
            <>
              Show less <ChevronUp className="size-3.5" />
            </>
          ) : (
            <>
              Show all ({orders.length}) <ChevronDown className="size-3.5" />
            </>
          )}
        </Button>
      )}
    </section>
  );
}
