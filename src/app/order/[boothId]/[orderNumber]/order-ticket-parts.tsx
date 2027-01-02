import { SocialLinksRow, Timestamp, formatMoney } from "@merqo/ui";
import { Button, cn } from "@merqo/ui/primitives";
import { Check } from "lucide-react";
import Link from "next/link";
import QRCode from "react-qr-code";

import { ReorderButton } from "@/components/order/reorder-button";
import type { parseOrderItems, resolveSocialLinks } from "@/lib/schemas";
import { formatOptions } from "@/lib/utils";
import { PlacedAgo } from "./placed-ago";

const ORDER_BUTTON_CLASS = "h-11 w-full rounded-xl px-5 text-base";

const PAST_STAMP: Record<"completed" | "cancelled" | "stale", string> = {
  completed: "Collected",
  cancelled: "Cancelled",
  stale: "Past order",
};

/**
 * The mark on an order that is over: a stamp saying how it ended, and the date
 * and time, in full. Both are there so that staff handed this screen can see at
 * a glance that it is not today's order, and a customer cannot present last
 * week's receipt as a current one.
 */
function PastOrderStamp({
  status,
  placedAt,
  completedAt,
}: {
  status: string;
  placedAt: string;
  completedAt: string | null;
}) {
  let kind: keyof typeof PAST_STAMP = "stale";
  if (status === "completed") kind = "completed";
  else if (status === "cancelled") kind = "cancelled";
  return (
    <div className="mt-3 flex flex-col items-center gap-2">
      <span
        className={cn(
          "inline-block -rotate-3 rounded-md border-2 px-4 py-1.5 font-display text-xl font-bold tracking-[0.18em] uppercase",
          kind === "cancelled"
            ? "border-status-cancelled text-status-cancelled"
            : "border-muted-foreground text-muted-foreground",
        )}
      >
        {PAST_STAMP[kind]}
      </span>
      <dl className="space-y-0.5 text-sm">
        <div className="flex justify-center gap-1.5">
          <dt className="text-muted-foreground">Placed</dt>
          <dd className="font-medium">
            <Timestamp value={placedAt} variant="datetime" />
          </dd>
        </div>
        {kind === "completed" && completedAt && (
          <div className="flex justify-center gap-1.5">
            <dt className="text-muted-foreground">Collected</dt>
            <dd className="font-medium">
              <Timestamp value={completedAt} variant="datetime" />
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

// The top of the ticket: the number, who it is for, and where. A past order's
// number is struck through, and one reopened late is stamped too. A receipt that
// still looked live could be shown at the counter as today's order, and the
// daily number resets, so yesterday's #012 would be indistinguishable from
// today's without it.
export function OrderHeader({
  number,
  customerName,
  boothName,
  past,
  stale,
  status,
  placedAt,
  completedAt,
}: {
  number: string;
  customerName: string;
  boothName: string | undefined;
  past: boolean;
  stale: boolean;
  status: string;
  placedAt: string;
  completedAt: string | null;
}) {
  return (
    <header className="px-[18px] py-3.5">
      <div data-order-head className="flex items-center justify-between gap-3">
        <h1
          className={cn(
            "font-mono text-[64px] leading-none font-bold tracking-tight",
            past &&
              "text-muted-foreground line-through decoration-muted-foreground/70 decoration-2",
            !past && status === "ready" && "text-status-ready",
          )}
        >
          #{number}
        </h1>
        <div data-order-who className="min-w-0 text-right leading-snug">
          <p className="text-base font-bold break-words">{customerName}</p>
          <p className="text-sm break-words text-muted-foreground">
            {boothName}
          </p>
          {!past && <PlacedAgo placedAt={placedAt} />}
        </div>
      </div>
      {/* Today's finished order says when in its status box instead. */}
      {stale && (
        <div className="text-center">
          <PastOrderStamp
            status={status}
            placedAt={placedAt}
            completedAt={completedAt}
          />
        </div>
      )}
    </header>
  );
}

type PayTag = "paid" | "checking" | "counter";

const PAY_TAG: Record<PayTag, { label: string; className: string }> = {
  paid: { label: "Paid", className: "bg-success/15 text-success" },
  checking: {
    label: "Checking payment",
    className: "bg-primary/15 text-primary",
  },
  counter: {
    label: "Pay at counter",
    className: "bg-primary/15 text-primary",
  },
};

export function payTag(
  order: { status: string; payment_status: string; total_cents: number },
  { past, stale }: { past: boolean; stale: boolean },
): PayTag | null {
  // A cancelled or reopened order makes no claim about money.
  if (stale || order.status === "cancelled") return null;
  if (order.payment_status === "confirmed") return "paid";
  if (order.payment_status === "claimed") return "checking";
  // A priced order at a booth that takes no payment through qkit: the stall
  // collects in person, and nothing else on the page says so.
  const unpaidHere =
    order.payment_status === "not_required" && order.total_cents > 0;
  return unpaidHere && !past ? "counter" : null;
}

function PayTagPill({ tag }: { tag: PayTag }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-sans text-sm font-semibold",
        PAY_TAG[tag].className,
      )}
    >
      {tag === "paid" && <Check className="size-3.5" aria-hidden="true" />}
      {PAY_TAG[tag].label}
    </span>
  );
}

// What was ordered, with prices where the booth charges. The customer's own
// record of the order, so unlike the vendor's ticket it keeps every price.
export function OrderLines({
  items,
  priced,
  totalCents,
  discountCode,
  discountCents,
  discountLabel,
  tag,
}: {
  items: ReturnType<typeof parseOrderItems>;
  priced: boolean;
  totalCents: number;
  discountCode: string | null;
  discountCents: number;
  discountLabel: string | null;
  tag: PayTag | null;
}) {
  return (
    <section data-order-lines className="space-y-1.5 px-[18px] pt-3.5 pb-1.5">
      {items.map((item, i) => (
        <div key={i} className="text-base">
          <div className="flex justify-between gap-2">
            <span className="min-w-0 break-words">
              <span className="font-mono text-muted-foreground">
                {item.quantity}×
              </span>{" "}
              {item.name}
            </span>
            {priced && (
              <span className="shrink-0 font-mono text-muted-foreground">
                {item.price_cents === null || item.price_cents === undefined
                  ? "Free"
                  : formatMoney(item.price_cents * item.quantity)}
              </span>
            )}
          </div>
          {formatOptions(item.options) && (
            <p className="pl-5 font-sans text-sm text-muted-foreground">
              {formatOptions(item.options)}
            </p>
          )}
        </div>
      ))}
      {priced && discountCode && discountCents > 0 && (
        <div className="flex justify-between pt-1 text-base text-muted-foreground">
          <span>
            {discountLabel ?? (
              <>
                Code <span className="font-mono">{discountCode}</span>
              </>
            )}
          </span>
          <span className="font-mono">-{formatMoney(discountCents)}</span>
        </div>
      )}
      {(priced || tag) && (
        <div className="mt-1 flex items-center justify-between gap-2 border-t border-border/60 pt-2.5 font-semibold">
          <span className="flex flex-wrap items-center gap-2">
            {priced && <span>Total</span>}
            {tag && <PayTagPill tag={tag} />}
          </span>
          {priced && (
            <span className="font-mono">{formatMoney(totalCents)}</span>
          )}
        </div>
      )}
    </section>
  );
}

// The poller holds this block's height while the server builds the code, so a
// change here changes PickupPlaceholder too.
export function PickupQr({
  url,
  number,
}: {
  url: string | null;
  number: string | number;
}) {
  if (!url) {
    return (
      <p className="flex min-h-11 items-center justify-center px-[18px] pt-3 text-center text-base font-semibold text-status-ready">
        Show your number #{number} at the counter
      </p>
    );
  }
  return (
    <section className="flex flex-col items-center gap-2 px-[18px] pt-3.5">
      {/* Always white: scanners need dark on light, in dark mode too. */}
      <div className="rounded-xl border border-border bg-white p-2.5">
        <QRCode value={url} size={148} />
      </div>
      <p className="text-base font-semibold text-primary">
        Show this at the pickup counter
      </p>
    </section>
  );
}

// Icons only, so the group carries the "follow this booth" wording.
export function SocialFollow({
  links,
  boothName,
}: {
  links: ReturnType<typeof resolveSocialLinks>;
  boothName: string | undefined;
}) {
  if (Object.keys(links).length === 0) return null;
  return (
    <div
      role="group"
      aria-label={`Follow ${boothName ?? "this booth"}`}
      className="mx-[18px] flex justify-center border-t border-border/50 pt-2 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:min-w-11 [&_a]:items-center [&_a]:justify-center"
    >
      <SocialLinksRow links={links} />
    </div>
  );
}

// One button, whatever the state: back to the menu while the order is live, and
// the same items again once it is over.
export function OrderButton({
  boothId,
  again,
  items,
  customerName,
}: {
  boothId: string;
  again: boolean;
  items: ReturnType<typeof parseOrderItems>;
  customerName: string;
}) {
  if (again && items.length > 0) {
    return (
      <ReorderButton
        boothId={boothId}
        // Client-safe lines only — cost_cents never leaves the server.
        lines={items.map((it) => ({
          menuItemId: it.menuItemId,
          quantity: it.quantity,
          options: it.options,
        }))}
        customerName={customerName}
        label="Order this again"
        variant="default"
        className={ORDER_BUTTON_CLASS}
      />
    );
  }
  return (
    <Button asChild variant="outline" className={ORDER_BUTTON_CLASS}>
      <Link href={`/order/${boothId}`}>
        {again ? "Order this again" : "Order more"}
      </Link>
    </Button>
  );
}
