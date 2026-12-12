import { isTerminal } from "@/lib/orders";
import { ticketAttention } from "@/lib/ticket";
import { useNow } from "@/hooks/use-now";
import type { BoardOrder, OrderStatus } from "@/lib/types";
import { ticketAge } from "./order-card-footer";

const DEFAULT_READY_STALE_MIN = 10;

// Ticket aging: the clock ticks every 30s (only while live) so the vendor sees
// at a glance how long an order has waited. nowMs is null until mounted
// (hydration-safe, see useNow): the card SSRs with no elapsed label and a
// "fresh" tone, then fills in on the client.
export function useOrderCardTiming({
  order,
  status,
  payStatus,
  awaitingArrival,
  overtaken,
  agingMin,
  overdueMin,
}: {
  order: BoardOrder;
  status: OrderStatus;
  payStatus: BoardOrder["payment_status"];
  awaitingArrival: boolean;
  overtaken: boolean;
  agingMin?: number;
  overdueMin?: number;
}) {
  const closed = isTerminal(status);
  const nowMs = useNow(30_000, !closed);
  const waitingOnCustomer = awaitingArrival && status === "pending";
  const { tone, ageMins } = ticketAge(
    nowMs,
    {
      createdAt: order.created_at,
      arrivedAt: order.arrived_at,
      status,
      awaitingArrival: waitingOnCustomer,
    },
    { agingMin, overdueMin },
  );
  const attention = ticketAttention({
    status,
    paymentStatus: payStatus,
    printStatus: order.print_status,
    printStatusUpdatedAt: order.print_status_updated_at,
    nowMs,
    overtaken: overtaken && !waitingOnCustomer,
    readyAt: order.ready_at,
    readyStaleMin: overdueMin ?? DEFAULT_READY_STALE_MIN,
  });
  const late =
    !closed && (tone === "overdue" || attention?.kind === "ready_too_long");
  return { closed, ageMins, late, attention, waitingOnCustomer };
}
