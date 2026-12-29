import Link from "next/link";
import { EmptyState } from "@merqo/ui";
import { Ticket } from "@/components/widgets/ticket";
import { OrderStatusBadge } from "@/components/board/order-status-badge";
import {
  formatElapsed,
  formatMoney,
  hasPrintActivity,
  lineTotalCents,
  sgtDateTime,
  type OrderDetail,
} from "@/lib/vendor-orders/order-detail";
import { buildPaymentReference } from "@/lib/payment-reference";
import { businessDayKey } from "@/lib/insights/day-summary";
import type { PaymentStatus, PrintStatus } from "@/lib/types";
import { MoveBackButton } from "./move-back-button";

const STEP_LABELS: Record<string, string> = {
  placed: "Order placed",
  pending: "Waiting for you",
  confirmed: "Confirmed",
  preparing: "Preparing",
  ready: "Ready",
  completed: "Completed",
  cancelled: "Cancelled",
};

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  not_required: "No payment expected",
  pending: "Waiting for payment",
  claimed: "Customer says paid, not yet confirmed",
  confirmed: "Payment confirmed",
};

// Nothing is still being waited for once an unpaid order is cancelled.
function paymentStatusLabel(
  order: Pick<OrderDetail["order"], "status" | "payment_status">,
): string {
  if (order.status === "cancelled" && order.payment_status === "pending") {
    return "Not paid";
  }
  return PAYMENT_STATUS_LABELS[order.payment_status];
}

const PRINT_STATUS_LABELS: Record<PrintStatus, string> = {
  not_required: "No printing",
  queued: "Queued",
  sent: "Sent to printer",
  printed: "Printed",
  failed: "Failed",
};

const PAYMENT_KIND_LABELS = {
  pointer: "Pay at counter",
  paynow: "QR",
} as const;

const CANCEL_REASON_LABELS = {
  vendor: "Cancelled by the vendor",
  no_show: "Customer did not collect",
  expired: "Expired before it was accepted",
  unpaid: "Cancelled for non-payment",
} as const;

const SOURCE_LABELS = { qr: "QR order", walkup: "Walk-up order" } as const;

function PayRefRow({
  payCode,
  createdAt,
}: {
  payCode: string | null | undefined;
  createdAt: string;
}) {
  if (!payCode) return null;
  return (
    <Row label="Pay ref">
      {buildPaymentReference(payCode, createdAt) ?? payCode}
    </Row>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Ticket as="section" className="mb-4 p-4">
      <h2 className="mb-2 text-base font-semibold">{title}</h2>
      {children}
    </Ticket>
  );
}

// Today's only: an older completion is history, not a slip to correct. The day
// is the business day, so a late service keeps its orders past midnight.
function completedToday(
  order: Pick<OrderDetail["order"], "status" | "completed_at">,
): boolean {
  return (
    order.status === "completed" &&
    order.completed_at !== null &&
    businessDayKey(order.completed_at) ===
      businessDayKey(new Date().toISOString())
  );
}

function TimelineSection({
  timeline,
  eventsFailed,
}: {
  timeline: OrderDetail["timeline"];
  eventsFailed: boolean;
}) {
  const first = timeline[0];
  const last = timeline[timeline.length - 1];
  const total =
    timeline.length > 1 && last.status !== "cancelled"
      ? formatElapsed(first.at, last.at)
      : null;
  return (
    <Section title="Status timeline">
      <ol className="space-y-3">
        {timeline.map((step, i) => {
          const cancelled = step.status === "cancelled";
          const since =
            i > 0 ? formatElapsed(timeline[i - 1].at, step.at) : null;
          return (
            <li
              key={step.key}
              data-cancelled={cancelled ? "true" : undefined}
              className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-l-2 pl-3 ${
                cancelled ? "border-status-cancelled" : "border-border"
              }`}
            >
              <span
                className={`text-sm font-medium ${
                  cancelled ? "text-status-cancelled" : ""
                }`}
              >
                {STEP_LABELS[step.status] ?? step.status}
              </span>
              <span className="text-right text-sm text-muted-foreground">
                <time dateTime={step.at}>{sgtDateTime(step.at)} SGT</time>
                {since && (
                  <span className="block text-xs">{since} after previous</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {total && (
        <p className="mt-3 text-xs text-muted-foreground">
          {total} from placed to {STEP_LABELS[last.status] ?? last.status}
        </p>
      )}
      {eventsFailed && (
        <p role="alert" className="mt-3 text-xs text-destructive">
          Could not load the status history. Refresh to try again.
        </p>
      )}
      {!eventsFailed &&
        timeline.length === 1 &&
        timeline[0].status === "placed" && (
          <p className="mt-3 text-xs text-muted-foreground">
            No status changes were recorded for this order.
          </p>
        )}
    </Section>
  );
}

export function OrderDetailView({
  detail,
  numberLabel,
  printkitUrl,
  backHref = "/dashboard/insights?view=orders",
}: {
  detail: OrderDetail;
  numberLabel: string | null;
  printkitUrl: string | null;
  backHref?: string;
}) {
  const { order, boothName, items, timeline, eventsFailed } = detail;
  const showPrint = hasPrintActivity(order.print_status);

  return (
    <div>
      <Link
        href={backHref}
        className="mb-4 inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline"
      >
        Back to Insights
      </Link>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">
          {numberLabel ? `Order #${numberLabel}` : "Order"}
        </h1>
        <OrderStatusBadge status={order.status} />
      </div>

      {completedToday(order) && (
        <MoveBackButton
          orderId={order.id}
          paymentStatus={order.payment_status}
        />
      )}

      <Section title="Summary">
        <dl className="divide-y">
          <Row label="Booth">{boothName}</Row>
          <Row label="Placed">{sgtDateTime(order.created_at)} SGT</Row>
          <Row label="Source">{SOURCE_LABELS[order.source]}</Row>
          {order.status === "cancelled" && order.cancel_reason && (
            <Row label="Cancel reason">
              {CANCEL_REASON_LABELS[order.cancel_reason]}
            </Row>
          )}
          <Row label="Customer">{order.customer_name || "No name given"}</Row>
        </dl>
      </Section>

      <Section title="Items">
        {items.length === 0 ? (
          <EmptyState
            size="compact"
            title="No item details were saved for this order."
          />
        ) : (
          <ul className="divide-y">
            {items.map((item, i) => {
              const lineTotal = lineTotalCents(item);
              return (
                <li
                  key={`${item.menuItemId}-${i}`}
                  className="flex items-start justify-between gap-4 py-2"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {item.quantity} x {item.name}
                    </p>
                    {item.options?.map((o) => (
                      <p
                        key={`${o.group}-${o.choice}`}
                        className="text-xs text-muted-foreground"
                      >
                        {o.group}: {o.choice}
                      </p>
                    ))}
                  </div>
                  {lineTotal !== undefined && (
                    <p className="text-sm tabular-nums">
                      {formatMoney(lineTotal)}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <dl className="mt-2 divide-y border-t">
          {order.discount_cents > 0 && (
            <Row label={order.discount_label ?? "Discount"}>
              -{formatMoney(order.discount_cents)}
            </Row>
          )}
          <Row label="Total">{formatMoney(order.total_cents)}</Row>
        </dl>
      </Section>

      <Section title="Payment">
        <p className="mb-1 text-xs text-muted-foreground">
          As recorded in qkit. The payment provider holds the full record.
        </p>
        <dl className="divide-y">
          <Row label="Method">
            {order.payment_method_kind
              ? PAYMENT_KIND_LABELS[order.payment_method_kind]
              : "None"}
          </Row>
          <Row label="Status">{paymentStatusLabel(order)}</Row>
          <PayRefRow payCode={order.pay_code} createdAt={order.created_at} />
          <Row label="Paid at">
            {order.paid_at ? `${sgtDateTime(order.paid_at)} SGT` : "Not paid"}
          </Row>
        </dl>
      </Section>

      <TimelineSection timeline={timeline} eventsFailed={eventsFailed} />

      {showPrint && (
        <Section title="Printing">
          <dl className="divide-y">
            <Row label="Print status">
              {PRINT_STATUS_LABELS[order.print_status]}
            </Row>
            {order.print_status_updated_at && (
              <Row label="Updated">
                {sgtDateTime(order.print_status_updated_at)} SGT
              </Row>
            )}
          </dl>
          {printkitUrl && (
            <a
              href={printkitUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline"
            >
              Open in printkit
            </a>
          )}
        </Section>
      )}
    </div>
  );
}
