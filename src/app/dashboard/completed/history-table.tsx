import Link from "next/link";
import { OrderStatusBadge } from "@/components/board/order-status-badge";
import type { NumberingBaselines } from "@/lib/numbering-baselines";
import { parseOrderItems } from "@/lib/schemas";
import { orderHasPricing } from "@/lib/utils";
import {
  PAYMENT_LABELS,
  PRINT_LABELS,
  itemsSummary,
  shownOrderNumber,
} from "@/lib/vendor-orders/display";
import {
  HISTORY_PAGE_SIZE,
  historySearchParams,
  type HistoryFilters,
} from "@/lib/vendor-orders/filters";
import type { OrderStatus, PaymentStatus, PrintStatus } from "@/lib/types";

export interface HistoryOrderRow {
  id: string;
  booth_id: string;
  order_number: string | null;
  customer_name: string;
  items: unknown;
  status: OrderStatus;
  total_cents: number;
  payment_status: PaymentStatus;
  print_status: PrintStatus;
  source: "qr" | "walkup";
  created_at: string;
}

export interface HistoryBooth {
  id: string;
  name: string;
  print_enabled: boolean;
}

const TIME_FORMAT = new Intl.DateTimeFormat("en-SG", {
  timeZone: "Asia/Singapore",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

function formatTotal(order: HistoryOrderRow): string {
  if (!orderHasPricing(parseOrderItems(order.items))) return "-";
  return `$${(order.total_cents / 100).toFixed(2)}`;
}

function Pill({ children, tone }: { children: string; tone?: "warn" }) {
  return (
    <span
      className={
        tone === "warn"
          ? "inline-flex whitespace-nowrap rounded-full border border-warning/35 bg-warning/12 px-2 py-0.5 text-xs font-medium text-warning"
          : "inline-flex whitespace-nowrap rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
      }
    >
      {children}
    </span>
  );
}

function PaymentPill({ status }: { status: PaymentStatus }) {
  return (
    <Pill tone={status === "pending" ? "warn" : undefined}>
      {PAYMENT_LABELS[status]}
    </Pill>
  );
}

export function HistoryTable({
  orders,
  booths,
  baselines,
  todayStartIso,
}: {
  orders: HistoryOrderRow[];
  booths: HistoryBooth[];
  baselines: Record<string, NumberingBaselines>;
  todayStartIso: string;
}) {
  const boothById = new Map(booths.map((b) => [b.id, b]));
  const multiBooth = booths.length > 1;

  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[44rem] text-left text-sm">
        <caption className="sr-only">Order history</caption>
        <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              Order
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Time (SGT)
            </th>
            {multiBooth && (
              <th scope="col" className="px-3 py-2 font-medium">
                Booth
              </th>
            )}
            <th scope="col" className="px-3 py-2 font-medium">
              Items
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Total
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Status
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Payment
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Print
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {orders.map((order) => {
            const booth = boothById.get(order.booth_id);
            const number =
              shownOrderNumber(order, baselines, todayStartIso) ?? "No number";
            const showPrint =
              booth?.print_enabled === true ||
              order.print_status !== "not_required";
            return (
              <tr key={order.id}>
                <td className="px-3 py-1">
                  <Link
                    href={`/dashboard/completed/${order.id}`}
                    className="flex min-h-11 flex-col justify-center font-semibold hover:underline"
                  >
                    <span>#{number}</span>
                    <span className="max-w-40 truncate text-xs font-normal text-muted-foreground">
                      {order.customer_name}
                      {order.source === "walkup" ? " (walk-up)" : ""}
                    </span>
                  </Link>
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  {TIME_FORMAT.format(new Date(order.created_at))}
                </td>
                {multiBooth && (
                  <td className="px-3 py-2">{booth?.name ?? "Unknown"}</td>
                )}
                <td className="max-w-56 truncate px-3 py-2">
                  {itemsSummary(order.items)}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                  {formatTotal(order)}
                </td>
                <td className="px-3 py-2">
                  <OrderStatusBadge status={order.status} />
                </td>
                <td className="px-3 py-2">
                  <PaymentPill status={order.payment_status} />
                </td>
                <td className="px-3 py-2">
                  {showPrint ? (
                    <Pill
                      tone={
                        order.print_status === "failed" ? "warn" : undefined
                      }
                    >
                      {PRINT_LABELS[order.print_status]}
                    </Pill>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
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
