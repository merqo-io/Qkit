import Link from "next/link";
import { EmptyState, Section as SharedSection, formatMoney } from "@merqo/ui";
import { OrderStatusBadge } from "@/components/board/order-status-badge";
import {
  boothPaymentKind,
  buildTimeline,
  formatStamp,
  maskCustomerName,
  printState,
  printkitHistoryUrl,
  summarizeAlerts,
  summarizeItems,
} from "@/lib/admin/order-inspector";
import { shapeOpsEvents } from "@/lib/admin/ops-events-feed";
import type { loadOrderDetail } from "@/lib/admin/order-inspector-queries";
import type { OrderStatus } from "@/lib/types";
import { elapsedLabel } from "@/lib/orders";

/** Gap since the previous event; elapsedLabel's "ago" would misread as "since now". */
function gapLabel(gapMs: number): string {
  const label = elapsedLabel(gapMs);
  return label === "just now" ? "<1 min" : label.replace(/ ago$/, "");
}

export type OrderDetailData = NonNullable<
  Awaited<ReturnType<typeof loadOrderDetail>>
>;

// The shared Section spaces its children with gap-4, which would spread the
// dense label/value rows apart; the single inner div keeps them tight.
function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <SharedSection
      title={title}
      description={note}
      className="gap-3 p-4 text-sm"
    >
      <div>{children}</div>
    </SharedSection>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-0.5">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words text-right font-mono text-xs">
        {value}
      </span>
    </div>
  );
}

type Order = OrderDetailData["order"];
type Booth = OrderDetailData["booth"];

function Header({ detail }: { detail: OrderDetailData }) {
  const { order, booth, vendorName, customerNumber } = detail;
  const showCustomerNumber =
    customerNumber !== null && customerNumber !== order.order_number;
  return (
    <header className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold">
          Order #{order.order_number ?? "?"}
          {showCustomerNumber && ` (customer sees #${customerNumber})`}
        </h1>
        <OrderStatusBadge status={order.status as OrderStatus} />
      </div>
      {/* As wide as one column below, so a value stays near its label. */}
      <div className="lg:w-1/2 lg:pr-3">
        <Row label="Order id" value={order.id} />
        <Row label="Booth" value={booth?.name ?? "Unknown booth"} />
        <Row
          label="Vendor"
          value={
            booth ? (
              <Link
                className="underline"
                href={`/admin/vendors/${booth.vendor_id}`}
              >
                {vendorName ?? booth.vendor_id}
              </Link>
            ) : (
              "-"
            )
          }
        />
        <Row label="Customer" value={maskCustomerName(order.customer_name)} />
        <Row label="Placed" value={formatStamp(order.created_at)} />
        <Row label="Source" value={order.source} />
      </div>
    </header>
  );
}

function TimelineSection({ events }: { events: OrderDetailData["events"] }) {
  const timeline = buildTimeline(events);
  return (
    <Section title="Status timeline">
      {timeline.length === 0 ? (
        <EmptyState size="compact" title="No status events recorded." />
      ) : (
        <ol className="space-y-1.5">
          {timeline.map((e) => (
            <li key={e.id} className="flex flex-wrap justify-between gap-2">
              <span>
                {e.label}
                <span className="ml-2 text-xs text-muted-foreground">
                  by {e.actorLabel}
                  {e.isSystem ? " (system)" : ""}
                </span>
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {formatStamp(e.at)}
                {e.gapMs !== null && ` (+${gapLabel(e.gapMs)})`}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

function PaymentSection({ order, booth }: { order: Order; booth: Booth }) {
  return (
    <Section
      title="Payment"
      note="QKit's copy of the payment state. Live paykit state is not checked here."
    >
      <Row label="Payment status (QKit's copy)" value={order.payment_status} />
      <Row label="Method" value={order.payment_method_kind ?? "-"} />
      <Row label="Paid at" value={formatStamp(order.paid_at)} />
      <Row
        label="Booth payment kind"
        value={boothPaymentKind(booth?.payment ?? null) ?? "-"}
      />
      <Row label="Paykit booking id" value={booth?.paykit_booking_id ?? "-"} />
      <Row label="Total" value={formatMoney(order.total_cents)} />
    </Section>
  );
}

function PrintSection({
  order,
  booth,
  nowMs,
}: {
  order: Order;
  booth: Booth;
  nowMs: number;
}) {
  const print = printState(
    order.print_status,
    order.print_status_updated_at,
    nowMs,
  );
  const printkitUrl =
    order.print_status !== "not_required" || booth?.print_enabled
      ? printkitHistoryUrl(process.env.NEXT_PUBLIC_PRINTKIT_URL)
      : null;
  return (
    <Section title="Print">
      <Row label="Print status" value={print.status} />
      <Row label="Updated" value={formatStamp(print.since)} />
      <Row
        label="Booth printing"
        value={booth?.print_enabled ? "enabled" : "off"}
      />
      {print.stuck && (
        <p className="mt-2 font-semibold text-status-cancelled">
          Label queued for over 2 minutes and not printed yet.
        </p>
      )}
      {printkitUrl && (
        <p className="mt-2 text-sm">
          <a
            href={printkitUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline"
          >
            Open in printkit
          </a>{" "}
          <span className="text-muted-foreground">
            Opens print history for the account you are signed in with.
          </span>
        </p>
      )}
    </Section>
  );
}

function AlertsSection({ detail }: { detail: OrderDetailData }) {
  const alerts = summarizeAlerts(detail.notification, detail.subs);
  const ready =
    alerts.telegram.state === "not_sent"
      ? "not sent"
      : `${alerts.telegram.state}, sent ${formatStamp(alerts.telegram.sentAt)}, taps ${alerts.telegram.tapCount}`;
  return (
    <Section title="Alerts">
      <Row label="Ready notification" value={ready} />
      {alerts.pushSubscriptions.length === 0 ? (
        <Row label="Web push" value="no subscriptions" />
      ) : (
        alerts.pushSubscriptions.map((s) => (
          <Row
            key={`${s.masked}-${s.createdAt}`}
            label="Web push"
            value={`${s.masked} (${s.tag})`}
          />
        ))
      )}
    </Section>
  );
}

function DiscountSection({ order }: { order: Order }) {
  const applied = !!order.discount_code || order.discount_cents > 0;
  return (
    <Section title="Discount">
      {applied ? (
        <>
          <Row label="Code" value={order.discount_code ?? "-"} />
          <Row label="Label" value={order.discount_label ?? "-"} />
          <Row label="Amount" value={formatMoney(order.discount_cents)} />
        </>
      ) : (
        <EmptyState size="compact" title="No discount applied." />
      )}
    </Section>
  );
}

function ItemsSection({ order }: { order: Order }) {
  const items = summarizeItems(order.items);
  return (
    <Section title="Items">
      {items.length === 0 ? (
        <EmptyState size="compact" title="No items on this order." />
      ) : (
        <ul className="space-y-1">
          {items.map((i, idx) => (
            <li key={`${i.name}-${idx}`} className="flex justify-between">
              <span>
                {i.quantity} x {i.name}
                {i.options && (
                  <span className="ml-2 text-xs text-muted-foreground">
                    {i.options}
                  </span>
                )}
              </span>
              <span className="font-mono text-xs">
                {i.lineCents === null ? "-" : formatMoney(i.lineCents)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function OpsSection({ detail }: { detail: OrderDetailData }) {
  const ops = shapeOpsEvents(detail.opsEvents, detail.vendorNames);
  return (
    <Section title="Ops events">
      {ops.length === 0 ? (
        <EmptyState size="compact" title="No ops events for this order." />
      ) : (
        <ul className="space-y-1">
          {ops.map((e) => (
            <li key={e.id} className="flex justify-between gap-2">
              <span>
                {e.kind} <span className="font-mono text-xs">{e.code}</span>
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {formatStamp(e.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Everything known about one order, in the order an admin troubleshoots it. */
export function OrderDetail({
  detail,
  nowMs,
}: {
  detail: OrderDetailData;
  nowMs: number;
}) {
  const { order, booth } = detail;
  return (
    <div className="space-y-6">
      <Header detail={detail} />
      {/* Columns, not a grid: they keep the reading order and leave no holes
          beside a short section. */}
      <div className="lg:columns-2 lg:gap-6 [&>*]:mb-6 [&>*]:break-inside-avoid">
        <TimelineSection events={detail.events} />
        <PaymentSection order={order} booth={booth} />
        <PrintSection order={order} booth={booth} nowMs={nowMs} />
        <AlertsSection detail={detail} />
        <DiscountSection order={order} />
        <ItemsSection order={order} />
        <OpsSection detail={detail} />
      </div>
    </div>
  );
}
