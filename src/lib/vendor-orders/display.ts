import { displayOrderNumber } from "@/lib/orders";
import {
  baselineFor,
  type NumberingBaselines,
} from "@/lib/numbering-baselines";
import { parseOrderItems } from "@/lib/schemas";
import type { PaymentStatus, PrintStatus } from "@/lib/types";

export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  not_required: "No payment due",
  pending: "Unpaid",
  claimed: "Claimed paid",
  confirmed: "Paid",
};

export const PRINT_LABELS: Record<PrintStatus, string> = {
  not_required: "Not printed",
  queued: "Print queued",
  sent: "Sent to printer",
  printed: "Printed",
  failed: "Print failed",
};

/**
 * The number the board and order card show for this order. Only today's
 * orders can rank against a daily baseline; older ones keep their permanent
 * number, matching the card.
 */
export function shownOrderNumber(
  order: { order_number: string | null; created_at: string; booth_id: string },
  baselines: Record<string, NumberingBaselines>,
  todayStartIso: string,
): string | null {
  if (order.order_number === null) return null;
  const baseline = baselineFor(
    order.created_at,
    baselines[order.booth_id],
    todayStartIso,
  );
  return baseline === null
    ? order.order_number
    : displayOrderNumber(order.order_number, baseline);
}

export function itemsSummary(items: unknown): string {
  const parsed = parseOrderItems(items);
  if (parsed.length === 0) return "No items";
  return parsed.map((i) => `${i.quantity} x ${i.name}`).join(", ");
}

/** First item and a count of the rest, for a one-line list row. */
export function shortItems(items: unknown): string {
  const parsed = parseOrderItems(items);
  if (parsed.length === 0) return "No items";
  const [first, ...rest] = parsed;
  const head = `${first.quantity} x ${first.name}`;
  return rest.length === 0 ? head : `${head} +${rest.length} more`;
}
