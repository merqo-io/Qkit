import Link from "next/link";
import { StatusBadge, formatMoney } from "@merqo/ui";
import { TouchInfoTooltip } from "../booths/touch-info-tooltip";
import { OrderStatusBadge } from "@/components/board/order-status-badge";
import { parseOrderItems } from "@/lib/schemas";
import type { PaymentStatus } from "@/lib/types";
import { orderHasPricing } from "@/lib/utils";
import { shortItems } from "@/lib/vendor-orders/display";
import {
  HISTORY_PAGE_SIZE,
  historySearchParams,
  type HistoryFilters,
} from "@/lib/vendor-orders/filters";
import {
  isCancelled,
  methodLabel,
  type StatementDay,
  type StatementRow,
} from "@/lib/vendor-orders/statement";

const PAYMENT_BADGE: Record<
  PaymentStatus,
  { label: string; className: string }
> = {
  confirmed: {
    label: "Paid",
    className:
      "text-status-payment-confirmed border-status-payment-confirmed/35 bg-status-payment-confirmed/12",
  },
  not_required: {
    label: "Collected",
    className:
      "text-status-completed border-status-completed/35 bg-status-completed/12",
  },
  pending: {
    label: "Unpaid",
    className:
      "text-status-pending border-status-pending/35 bg-status-pending/12",
  },
  claimed: {
    label: "To check",
    className:
      "text-status-payment-claimed border-status-payment-claimed/35 bg-status-payment-claimed/12",
  },
};

const DAY_FORMAT = new Intl.DateTimeFormat("en-SG", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "short",
});

const TIME_FORMAT = new Intl.DateTimeFormat("en-SG", {
  timeZone: "Asia/Singapore",
  hour: "numeric",
  minute: "2-digit",
});

function dayLabel(day: string): string {
  return DAY_FORMAT.format(new Date(`${day}T00:00:00Z`));
}

function amountOf(row: StatementRow): string {
  if (!orderHasPricing(parseOrderItems(row.items))) return "-";
  return formatMoney(row.total_cents);
}

function DayHeader({ day, hint }: { day: StatementDay; hint: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-1 pb-1.5">
      <div className="flex items-center gap-1.5">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {dayLabel(day.day)}
        </h2>
        {hint && (
          <TouchInfoTooltip
            content="Each day runs until 4am, so late-night orders count with the evening before."
            ariaLabel="About business days"
            trigger="tap"
          />
        )}
      </div>
      <p className="font-mono text-sm tabular-nums text-muted-foreground">
        {formatMoney(day.receivedCents)} received
        {day.pendingCents > 0 && (
          <span className="text-status-payment-claimed">
            {" "}
            · {formatMoney(day.pendingCents)} pending
          </span>
        )}
      </p>
    </div>
  );
}

function StatementRowItem({
  row,
  number,
  boothName,
}: {
  row: StatementRow;
  number: string | null;
  boothName?: string;
}) {
  const cancelled = isCancelled(row);
  return (
    <li>
      <Link
        href={`/dashboard/completed/${row.id}`}
        className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/50"
      >
        <div className="min-w-0">
          <p
            className={`truncate text-sm font-medium ${cancelled ? "line-through text-muted-foreground" : ""}`}
          >
            <span className="font-mono">{number ? `#${number}` : "Order"}</span>
            {" · "}
            {shortItems(row.items)}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>{TIME_FORMAT.format(new Date(row.created_at))}</span>
            <span>{methodLabel(row.payment_method_kind)}</span>
            {boothName && <span>{boothName}</span>}
            {cancelled ? (
              <OrderStatusBadge status="cancelled" />
            ) : (
              <StatusBadge status={row.payment_status} config={PAYMENT_BADGE} />
            )}
          </p>
        </div>
        <p
          className={`shrink-0 text-right font-mono text-sm tabular-nums ${cancelled ? "line-through text-muted-foreground" : "font-medium"}`}
        >
          {amountOf(row)}
        </p>
      </Link>
    </li>
  );
}

export function HistoryList({
  days,
  booths,
  numberOf,
}: {
  days: StatementDay[];
  booths: { id: string; name: string }[];
  numberOf: (row: StatementRow) => string | null;
}) {
  const boothById = new Map(booths.map((b) => [b.id, b.name]));
  const multiBooth = booths.length > 1;
  return (
    <div className="flex flex-col gap-5">
      {days.map((day, i) => (
        <section key={day.day} aria-label={dayLabel(day.day)}>
          <DayHeader day={day} hint={i === 0} />
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {day.rows.map((row) => (
              <StatementRowItem
                key={row.id}
                row={row}
                number={numberOf(row)}
                boothName={
                  multiBooth
                    ? (boothById.get(row.booth_id) ?? "Unknown")
                    : undefined
                }
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function pageHref(filters: HistoryFilters, page: number): string {
  const qs = historySearchParams(filters, { page }).toString();
  return qs
    ? `/dashboard/insights?view=orders&${qs}`
    : "/dashboard/insights?view=orders";
}

export function HistoryPagination({
  filters,
  total,
}: {
  filters: HistoryFilters;
  total: number;
}) {
  const first = (filters.page - 1) * HISTORY_PAGE_SIZE + 1;
  const last = Math.min(filters.page * HISTORY_PAGE_SIZE, total);
  const hasPrev = filters.page > 1;
  const hasNext = last < total;
  const linkClass =
    "inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted";
  const disabledClass = `${linkClass} pointer-events-none opacity-50`;

  return (
    <nav
      aria-label="Pagination"
      className="mt-4 flex flex-wrap items-center justify-between gap-3"
    >
      <p className="text-sm text-muted-foreground">
        {first}-{last} of {total}
      </p>
      <div className="flex gap-2">
        {hasPrev ? (
          <Link
            href={pageHref(filters, filters.page - 1)}
            className={linkClass}
          >
            Previous
          </Link>
        ) : (
          <span aria-disabled="true" className={disabledClass}>
            Previous
          </span>
        )}
        {hasNext ? (
          <Link
            href={pageHref(filters, filters.page + 1)}
            className={linkClass}
          >
            Next
          </Link>
        ) : (
          <span aria-disabled="true" className={disabledClass}>
            Next
          </span>
        )}
      </div>
    </nav>
  );
}
