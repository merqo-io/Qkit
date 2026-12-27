import type { AdminOverviewProps } from "@merqo/ui";
import { OrderStatusBadge } from "@/components/board/order-status-badge";
import { formatStamp } from "@/lib/admin/order-inspector";
import { elapsedLabel } from "@/lib/orders";
import type { StuckOrder } from "@/lib/stuck-orders";
import { ResolveMessageButton } from "../resolve-message-button";

type Item = NonNullable<AdminOverviewProps["attention"]>[number];

/** Rows of each sort the overview lists before it points at the full list. */
export const ATTENTION_PREVIEW = 5;

const SUPPORT_CATEGORY_LABEL: Record<string, string> = {
  pass: "Event pass",
  payment: "Payment",
  pro: "Plan / billing",
  other: "Something else",
};

export type HelpRequest = {
  id: string;
  user_id: string;
  category: string;
  body: string;
  created_at: string;
  vendorName: string;
};

/** `capped` means the read stopped at its limit, so there may be more. */
export type HelpInbox = { rows: HelpRequest[]; capped: boolean };

export type StuckQueue = {
  orders: StuckOrder[];
  boothNameById: Map<string, string>;
  /** Says whether a missing name means no booth or a failed read. */
  fallbackName: string;
};

/** A count that may have stopped at a read limit reads "200+". */
export const atLeast = (n: number, capped: boolean) =>
  capped ? `${n}+` : String(n);

/** The category, time, message and action of one request, as phrasing content. */
export function HelpRequestBody({ request }: { request: HelpRequest }) {
  return (
    <>
      <span className="block font-mono text-xs">
        <span className="font-semibold">
          {SUPPORT_CATEGORY_LABEL[request.category] ?? request.category}
        </span>
        {" · "}
        <span>{formatStamp(request.created_at)}</span>
      </span>
      <span className="mt-1 line-clamp-2">{request.body}</span>
      <span className="mt-2 block">
        <ResolveMessageButton id={request.id} />
      </span>
    </>
  );
}

function helpItems(help: HelpInbox | null): Item[] {
  if (!help) {
    return [
      {
        id: "help-failed",
        title: "Help requests could not be loaded",
        detail: "Reload to try again.",
      },
    ];
  }
  const items: Item[] = help.rows.slice(0, ATTENTION_PREVIEW).map((m) => ({
    id: `help-${m.id}`,
    title: m.vendorName,
    href: `/admin/vendors/${m.user_id}`,
    detail: <HelpRequestBody request={m} />,
  }));
  const hidden = help.rows.length - items.length;
  if (hidden > 0) {
    items.push({
      id: "help-more",
      title: `${atLeast(hidden, help.capped)} more help requests`,
      href: "#help-requests",
    });
  }
  return items;
}

function stuckItems(stuck: StuckQueue | null): Item[] {
  if (!stuck) {
    return [
      {
        id: "stuck-failed",
        title: "Stuck orders could not be checked",
        detail: "Reload to try again.",
      },
    ];
  }
  const items: Item[] = stuck.orders.slice(0, ATTENTION_PREVIEW).map((o) => ({
    id: `stuck-${o.id}`,
    title: stuck.boothNameById.get(o.booth_id) ?? stuck.fallbackName,
    href: `/admin/orders/${o.id}`,
    detail: `Order stuck since ${elapsedLabel(o.stuckForMs)}`,
    status: <OrderStatusBadge status={o.status} />,
  }));
  const hidden = stuck.orders.length - items.length;
  if (hidden > 0) {
    items.push({
      id: "stuck-more",
      title: `${hidden} more stuck orders`,
      href: "#stuck-orders",
    });
  }
  return items;
}

/**
 * Help requests first, then stuck orders. One failed source is said in its own
 * row so the other stays usable; `null` only when neither could be read.
 */
export function attentionItems(
  help: HelpInbox | null,
  stuck: StuckQueue | null,
): Item[] | null {
  if (!help && !stuck) return null;
  return [...helpItems(help), ...stuckItems(stuck)];
}
