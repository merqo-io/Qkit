"use client";

import type { CSSProperties } from "react";
import { cn } from "@merqo/ui/primitives";
import { AlertTriangle, Banknote, Bell, Clock, Printer } from "lucide-react";
import { count, isNil } from "@/lib/utils";

import {
  ageLabel,
  elapsedMinutes,
  orderAgeTone,
  type AgeTone,
} from "@/lib/orders";
import type { TicketAttention } from "@/lib/ticket";
import type { OrderStatus } from "@/lib/types";

const ATTENTION_ICON: Record<TicketAttention["kind"], typeof AlertTriangle> = {
  payment_claimed: Banknote,
  print_failed: Printer,
  print_stuck: Printer,
  ready_too_long: Bell,
  overtaken: AlertTriangle,
  unpaid: Banknote,
};

/**
 * Ticket-aging tone + elapsed minutes, counted from the customer's check-in
 * when there is one, else from creation. `nowMs` is null before mount (see
 * useNow), which yields no label and a "fresh" tone. An order still waiting
 * for its customer to check in has no timer at all: nothing is cooking or
 * waiting on staff yet. Pending is forced "fresh" too, so a pending order never
 * gets the amber/red wash meant for food getting cold.
 */
export function ticketAge(
  nowMs: number | null,
  order: {
    createdAt: string;
    arrivedAt?: string | null;
    status: OrderStatus;
    awaitingArrival?: boolean;
  },
  thresholds: { agingMin: number | undefined; overdueMin: number | undefined },
): { tone: AgeTone; ageMins: number | null } {
  const { createdAt, arrivedAt, status, awaitingArrival } = order;
  const { agingMin, overdueMin } = thresholds;
  if (isNil(nowMs) || awaitingArrival) return { tone: "fresh", ageMins: null };
  const elapsedMs = nowMs - Date.parse(arrivedAt ?? createdAt);
  return {
    tone:
      status === "pending"
        ? "fresh"
        : orderAgeTone(elapsedMs, agingMin, overdueMin),
    ageMins: elapsedMinutes(elapsedMs),
  };
}

const STAGE_LABEL: Record<OrderStatus, string> = {
  pending: "Waiting",
  confirmed: "Waiting",
  preparing: "Preparing",
  ready: "Ready",
  completed: "Completed",
  cancelled: "Cancelled",
};

const STAGE_COLOR: Record<OrderStatus, string> = {
  pending: "var(--status-pending)",
  confirmed: "var(--status-pending)",
  preparing: "var(--status-preparing)",
  ready: "var(--status-ready)",
  completed: "var(--status-completed)",
  cancelled: "var(--status-cancelled)",
};

/** The current stage, as the word a vendor would say it. */
export function stageLabel(
  status: OrderStatus,
  awaitingArrival: boolean,
): string {
  return awaitingArrival && status === "pending"
    ? "Not here yet"
    : STAGE_LABEL[status];
}

function StagePill({
  status,
  awaitingArrival,
}: {
  status: OrderStatus;
  awaitingArrival: boolean;
}) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[color-mix(in_oklch,var(--pc)_var(--card-band-tint),var(--card))] px-2.5 py-1 text-xs whitespace-nowrap text-foreground before:size-[7px] before:rounded-full before:bg-(--pc) before:content-['']"
      style={{ "--pc": STAGE_COLOR[status] } as CSSProperties}
    >
      {stageLabel(status, awaitingArrival)}
    </span>
  );
}

// Timer bottom-left, current stage bottom-right. Late is a word and an icon as
// well as a colour, so it does not rest on telling amber from grey. The timer is
// absent before mount (ageMins is null until then, see useNow) and for a card
// still waiting on its customer or already closed.
export function TicketFooter({
  ageMins,
  late,
  status,
  awaitingArrival,
}: {
  ageMins: number | null;
  late: boolean;
  status: OrderStatus;
  awaitingArrival: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 pt-2.5 pb-3.5 text-[13px] text-muted-foreground">
      {ageMins !== null && ageMins !== undefined ? (
        <span
          className={cn(
            "inline-flex items-center gap-1.5 tabular-nums",
            late && "font-medium text-card-amber-text",
          )}
          title="Time since the order arrived"
          aria-label={`${count(ageMins, "minute")} since arrival${late ? ", late" : ""}`}
        >
          {late ? (
            <AlertTriangle className="size-3.5" aria-hidden="true" />
          ) : (
            <Clock className="size-3.5" aria-hidden="true" />
          )}
          {ageLabel(ageMins)}
          {late && <span aria-hidden="true">· Late</span>}
        </span>
      ) : (
        <span />
      )}
      <StagePill status={status} awaitingArrival={awaitingArrival} />
    </div>
  );
}

const BAND_COLOR: Record<TicketAttention["tone"], string> = {
  money: "blue",
  heads_up: "amber",
  problem: "red",
};

// The card's single attention band (see ticketAttention): one message, full
// width, 40px. Blue is money, amber a heads-up, red a problem. When `onTap` is
// given the whole band is the button, as for a failed label that reprints.
export function AttentionBand({
  attention,
  onTap,
  disabled,
}: {
  attention: TicketAttention;
  onTap?: () => void;
  disabled?: boolean;
}) {
  const Icon = ATTENTION_ICON[attention.kind];
  const color = BAND_COLOR[attention.tone];
  const className =
    "flex h-10 w-full items-center gap-2 overflow-hidden border-l-4 px-3 text-left text-sm whitespace-nowrap";
  const style = {
    borderColor: `var(--card-${color})`,
    color: `var(--card-${color}-text)`,
    background: `color-mix(in oklch, var(--card-${color}) var(--card-band-tint), var(--card))`,
  } as CSSProperties;
  const content = (
    <>
      <Icon className="size-[18px] shrink-0" aria-hidden="true" />
      <span className="font-medium">{attention.label}</span>
      {attention.detail && (
        <span className="truncate opacity-85">{attention.detail}</span>
      )}
    </>
  );
  return onTap ? (
    <button
      type="button"
      className={className}
      style={style}
      onClick={onTap}
      disabled={disabled}
      data-band={color}
    >
      {content}
    </button>
  ) : (
    <div className={className} style={style} data-band={color}>
      {content}
    </div>
  );
}
