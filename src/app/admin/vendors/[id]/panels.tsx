import Link from "next/link";
import { Check, Circle } from "lucide-react";
import { EmptyState, formatMoney } from "@merqo/ui";
import { cn } from "@merqo/ui/primitives";
import type { VendorDetail } from "@/lib/admin-vendors";
import { formatStamp } from "@/lib/admin/order-inspector";
import { TIER_LABEL } from "@/lib/plan";
import { ResolveMessageButton } from "../../resolve-message-button";

const CATEGORY_LABEL: Record<string, string> = {
  pass: "Event pass",
  payment: "Payment",
  pro: "Plan / billing",
  other: "Something else",
};

/** A milestone row in the activation timeline: reached (date) or still pending. */
function Milestone({ label, at }: { label: string; at: string | null }) {
  return (
    <li className="flex items-center gap-2.5 text-sm">
      {at ? (
        <Check className="size-4 shrink-0 text-success" />
      ) : (
        <Circle className="size-4 shrink-0 text-muted-foreground/40" />
      )}
      <span className={cn(!at && "text-muted-foreground")}>{label}</span>
      <span className="ml-auto font-mono text-xs text-muted-foreground">
        {at ? at.slice(0, 10) : "-"}
      </span>
    </li>
  );
}

function Activation({ vendor }: { vendor: VendorDetail }) {
  return (
    <ul className="space-y-2 rounded-xl border border-border bg-card px-4 py-3">
      <Milestone label="Signed up" at={vendor.createdAt} />
      <Milestone label="Created a booth" at={vendor.firstBoothAt} />
      <Milestone label="Took first order" at={vendor.firstOrderAt} />
      <Milestone
        label="Subscribed"
        at={vendor.paid ? vendor.createdAt : null}
      />
    </ul>
  );
}

function Booths({ booths }: { booths: VendorDetail["booths"] }) {
  if (booths.length === 0) {
    return <EmptyState size="compact" title="No booths yet." />;
  }
  return (
    <ul className="space-y-2">
      {booths.map((booth) => (
        <li
          key={booth.id}
          className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-1 text-sm"
        >
          <Link
            href={`/admin/booths/${booth.id}`}
            className="flex min-h-11 min-w-11 items-center font-medium wrap-anywhere underline decoration-border underline-offset-4"
          >
            {booth.name}
          </Link>
          <span className="flex flex-wrap items-center justify-end gap-2 text-xs">
            {!booth.isActive && (
              <span className="text-muted-foreground">Paused</span>
            )}
            {booth.errors > 0 && (
              <span
                className="rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 font-semibold text-destructive"
                aria-label={`${booth.errors} config errors`}
              >
                {booth.errors} {booth.errors === 1 ? "error" : "errors"}
              </span>
            )}
            {booth.warnings > 0 && (
              <span
                className="rounded-full border border-warning/35 bg-warning/12 px-2 py-0.5 font-semibold text-warning"
                aria-label={`${booth.warnings} config warnings`}
              >
                {booth.warnings} {booth.warnings === 1 ? "warning" : "warnings"}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

function RecentOrders({ orders }: { orders: VendorDetail["recentOrders"] }) {
  if (orders.length === 0) {
    return <EmptyState size="compact" title="No orders yet." />;
  }
  return (
    <ul className="space-y-2">
      {orders.map((o) => (
        <li key={o.id}>
          <Link
            href={`/admin/orders/${o.id}`}
            className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 rounded-xl border border-border bg-card px-4 py-3 text-sm hover:bg-muted/40"
          >
            <span>
              <span className="font-mono font-semibold">
                #{o.order_number ?? "-"}
              </span>{" "}
              <span className="text-muted-foreground">
                {o.boothName} · {o.status}
              </span>
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              {formatMoney(o.total_cents)} · {formatStamp(o.created_at)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function HelpRequests({ messages }: { messages: VendorDetail["messages"] }) {
  if (messages.length === 0) {
    return <EmptyState size="compact" title="No messages from this vendor." />;
  }
  return (
    <div className="space-y-2">
      {messages.map((m) => (
        <div
          key={m.id}
          className={cn(
            "rounded-xl border px-4 py-3 text-sm",
            m.status === "open"
              ? "border-primary/30 bg-primary/[0.04]"
              : "border-border bg-card opacity-70",
          )}
        >
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-3">
            <span className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-xs font-semibold">
                {CATEGORY_LABEL[m.category] ?? m.category}
              </span>
              {m.status === "resolved" && (
                <span className="text-xs text-muted-foreground">Resolved</span>
              )}
              <span className="font-mono text-xs text-muted-foreground">
                {formatStamp(m.created_at)}
              </span>
            </span>
            {m.status === "open" && <ResolveMessageButton id={m.id} />}
          </div>
          <p className="whitespace-pre-wrap wrap-anywhere">{m.body}</p>
        </div>
      ))}
    </div>
  );
}

function Plan({ entitlement }: { entitlement: VendorDetail["entitlement"] }) {
  return (
    <div className="space-y-1 rounded-xl border border-border bg-card px-4 py-3 text-sm">
      <p>
        {TIER_LABEL[entitlement.tier]}
        {entitlement.founder && " (founder)"}
      </p>
      {entitlement.eventPass && (
        <p className="font-mono text-xs text-muted-foreground">
          Event Pass {entitlement.eventPass.startsAt.slice(0, 10)} to{" "}
          {entitlement.eventPass.endsAt.slice(0, 10)}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Plans are managed from the merqo admin.
      </p>
    </div>
  );
}

export function vendorPanels(vendor: VendorDetail) {
  return [
    { title: "Activation", content: <Activation vendor={vendor} /> },
    { title: "Booths", content: <Booths booths={vendor.booths} /> },
    {
      title: "Recent orders",
      content: <RecentOrders orders={vendor.recentOrders} />,
    },
    {
      title: "Help requests",
      content: <HelpRequests messages={vendor.messages} />,
    },
    { title: "Plan", content: <Plan entitlement={vendor.entitlement} /> },
  ];
}
