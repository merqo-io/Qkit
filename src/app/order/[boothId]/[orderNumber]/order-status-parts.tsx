"use client";

import { Timestamp } from "@merqo/ui";
import { cn } from "@merqo/ui/primitives";
import {
  BellRing,
  Check,
  ChefHat,
  ClipboardCheck,
  ShoppingBag,
  WifiOff,
} from "lucide-react";

import {
  CANCELLED_AFTER_PAYMENT_DETAIL,
  OFFLINE_NOTICE,
  staleNotice,
} from "./order-status-copy";
import {
  estimateRangeLabel,
  isTerminal,
  orderStageIndex,
  queuePositionLabel,
  ORDER_STAGES,
  type OrderStage,
} from "@/lib/orders";
import type { OrderStatus } from "@/lib/types";

const STAGE_LABEL: Record<OrderStage, string> = {
  received: "Received",
  preparing: "Preparing",
  ready: "Ready",
  collected: "Collected",
};

const STAGE_ICON: Record<OrderStage, typeof Check> = {
  received: ClipboardCheck,
  preparing: ChefHat,
  ready: BellRing,
  collected: ShoppingBag,
};

/**
 * The order's four stages on one line, all visible from the start so the
 * finish is in sight the whole wait. Stages already reached are filled; the
 * one the order is on carries the stage's own icon and a slow pulse; the rest
 * are outlines. "Received" is reached the moment the page loads, so the track
 * never opens empty: a wait that has visibly begun is easier to sit through
 * than one that looks like nothing has happened yet.
 */
export function StageTrack({ status }: { status: OrderStatus }) {
  const current = orderStageIndex(status);
  return (
    <ol aria-label="Order progress" className="flex items-start">
      {ORDER_STAGES.map((stage, i) => {
        const reached = i <= current;
        const isCurrent = i === current;
        const Icon = i < current ? Check : STAGE_ICON[stage];
        return (
          <li
            key={stage}
            aria-current={isCurrent ? "step" : undefined}
            className="relative flex flex-1 flex-col items-center gap-1"
          >
            {/* The connector into this stage, drawn behind the node. */}
            {i > 0 && (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-4 right-1/2 left-[-50%] h-0.5 -translate-y-1/2",
                  reached ? "bg-primary" : "bg-border",
                )}
              />
            )}
            <span className="relative z-10 flex size-8 items-center justify-center">
              {isCurrent && status !== "completed" && (
                <span
                  aria-hidden="true"
                  className="stage-pulse absolute inset-0 rounded-full bg-primary/35"
                />
              )}
              <span
                className={cn(
                  "relative flex size-8 items-center justify-center rounded-full border-2 transition-colors",
                  reached
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground",
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
              </span>
            </span>
            <span
              className={cn(
                "text-[13px] leading-tight",
                isCurrent ? "font-bold text-foreground" : "font-medium",
                !reached && "text-muted-foreground",
              )}
            >
              {STAGE_LABEL[stage]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// Range-based rather than a precise countdown: waiting-line research says
// uncertainty is what makes a wait feel worse, not the wait itself, so a
// visible-but-honest estimate beats hiding it or over-promising a single
// number. Falls back to queue position when there is not enough recent history
// for a time estimate yet; queue position stops applying once the order is
// being made.
function estimateCell(
  status: OrderStatus,
  wait: { seconds: number | null; ordersAhead: number } | null,
): { label: string; value: string } | null {
  if (!wait) return null;
  if (wait.seconds !== null) {
    const value = estimateRangeLabel(wait.seconds);
    // "Ready in about any moment now" does not read.
    const label = value.endsWith("min") ? "Ready in about" : "Ready";
    return { label, value };
  }
  if (status === "preparing") return null;
  return { label: "Your place", value: queuePositionLabel(wait.ordersAhead) };
}

const CELL_LABEL_CLASS = "block text-sm leading-tight text-muted-foreground";

function EstimateHalf({ label, value }: { label: string; value: string }) {
  return (
    <div className="pl-2">
      <span className={CELL_LABEL_CLASS}>{label}</span>
      <p className="font-display text-xl font-semibold text-balance text-primary">
        {value}
      </p>
    </div>
  );
}

const LIVE_REGION = { role: "status", "aria-live": "polite" } as const;

// Ready is drawn in its own colour and cancelled is tinted red.
const BOX_TINT: Partial<Record<OrderStatus, string>> = {
  ready: "fade-rise border-2 border-status-ready bg-status-ready/10",
  cancelled: "bg-status-cancelled/[0.08]",
};

function TimeRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">
        <Timestamp value={value} variant="datetime" />
      </dd>
    </div>
  );
}

// The order's times, with the full date: staff handed an old ticket can see it
// is not today's.
function OrderTimes({
  status,
  placedAt,
  completedAt,
}: {
  status: OrderStatus;
  placedAt: string;
  completedAt: string | null;
}) {
  return (
    <dl className="mt-2 space-y-0.5 text-left text-base">
      <TimeRow label="Ordered" value={placedAt} />
      {status === "completed" && completedAt && (
        <TimeRow label="Collected" value={completedAt} />
      )}
    </dl>
  );
}

// The line under the headline. A cancelled order keeps its reason and then says
// how to get money back, once even when the reason is that line.
function StatusDetail({
  status,
  detail,
}: {
  status: OrderStatus;
  detail: string | null;
}) {
  const cancelled = status === "cancelled";
  return (
    <>
      {detail && !(cancelled && detail === CANCELLED_AFTER_PAYMENT_DETAIL) && (
        <p
          className={cn(
            "mt-0.5 text-base text-balance",
            status === "ready"
              ? "font-medium text-foreground"
              : "text-muted-foreground",
          )}
        >
          {detail}
        </p>
      )}
      {cancelled && (
        <p className="mt-1 text-base font-medium text-balance">
          {CANCELLED_AFTER_PAYMENT_DETAIL}
        </p>
      )}
    </>
  );
}

// A finished order shows its times in place of the detail line, except a
// cancelled one, whose line is the reason. A split box has no room for it
// unless it carries news the two halves do not.
function detailFor(
  status: OrderStatus,
  detail: string,
  {
    split,
    showDetail,
    timed,
  }: { split: boolean; showDetail: boolean; timed: boolean },
): string | null {
  if (split && !showDetail) return null;
  if (status === "completed" && timed) return null;
  return detail;
}

/**
 * The tinted box under the track: where the order stands. While it is waiting
 * to be made or being made it splits in two (now, and how long); otherwise it
 * is a headline with one line of detail, or the order's times once it is over.
 */
export function StatusBox({
  status,
  copy,
  split = false,
  wait = null,
  showDetail = false,
  times,
  announce = true,
}: {
  status: OrderStatus;
  copy: { headline: string; detail: string };
  split?: boolean;
  wait?: { seconds: number | null; ordersAhead: number } | null;
  // Keeps the detail line under a split box, for news it does not carry.
  showDetail?: boolean;
  // When a finished order was placed and collected.
  times?: { placedAt: string; completedAt: string | null };
  announce?: boolean;
}) {
  const ready = status === "ready";
  const estimate = split ? estimateCell(status, wait) : null;
  const nowValue = status === "preparing" ? "Making it" : "In the queue";
  return (
    <div
      className={cn(
        "mx-[18px] rounded-xl bg-primary/[0.12] px-3.5 py-3 text-center",
        BOX_TINT[status],
      )}
    >
      <div
        className={cn(estimate && "grid grid-cols-2 divide-x divide-border")}
      >
        {/* Live region: always mounted, with only its text changing on a
          poll, so a screen reader announces the move to Ready (SC 4.1.3). */}
        <div {...(announce && LIVE_REGION)} className={cn(estimate && "pr-2")}>
          {split && <span className={CELL_LABEL_CLASS}>Now</span>}
          <p
            className={cn(
              "font-display font-semibold text-balance",
              ready ? "text-[28px] leading-tight text-status-ready" : "text-xl",
            )}
          >
            {split ? nowValue : copy.headline}
          </p>
        </div>
        {estimate && <EstimateHalf {...estimate} />}
      </div>
      <StatusDetail
        status={status}
        detail={detailFor(status, copy.detail, {
          split,
          showDetail,
          timed: times !== undefined,
        })}
      />
      {times && <OrderTimes status={status} {...times} />}
    </div>
  );
}

// Misses in a row before the page admits it has lost touch. One miss is a
// blip on event-site signal; two is ten seconds of saying something stale.
const STALE_AFTER_MISSES = 2;

/** The lost-touch notice under the box; the last known status stays above it. */
export function ConnectionNotice({
  status,
  misses,
  lastCheckedAt,
  offline,
}: {
  status: OrderStatus;
  misses: number;
  lastCheckedAt: number | null;
  offline: boolean;
}) {
  if (isTerminal(status) || (!offline && misses < STALE_AFTER_MISSES))
    return null;
  return (
    <p
      role="status"
      aria-live="polite"
      className="mx-[18px] mt-3 flex items-center justify-center gap-2 rounded-full border border-warning/40 bg-warning/10 px-3 py-1.5 text-center text-base font-medium text-warning"
    >
      <WifiOff className="size-4 shrink-0" aria-hidden="true" />
      {offline ? OFFLINE_NOTICE : staleNotice(lastCheckedAt)}
    </p>
  );
}
