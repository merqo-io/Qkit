import Link from "next/link";
import { OrderStatusBadge } from "@/components/board/order-status-badge";
import { Paginated } from "@/components/widgets/paginated";
import { elapsedLabel } from "@/lib/orders";
import type { StuckOrder } from "@/lib/stuck-orders";

/**
 * Operational alert list: orders sitting in a non-terminal status well past
 * a same-day F&B queue's normal window (see `findStuckOrders`,
 * `@/lib/stuck-orders`). The overview uses it for the orders past the ones its
 * attention list shows. Renders nothing when the list is empty.
 */
export function StuckOrdersSection({
  stuckOrders,
  boothNameById,
  fallbackName = "Unknown booth",
  title = "Stuck orders",
  id,
}: {
  stuckOrders: StuckOrder[];
  boothNameById: Map<string, string>;
  fallbackName?: string;
  title?: string;
  id?: string;
}) {
  if (stuckOrders.length === 0) return null;

  return (
    <section id={id} className="space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {title} · {stuckOrders.length}
      </h2>
      <Paginated pageSize={8} className="grid gap-2 lg:grid-cols-2">
        {stuckOrders.map((o) => (
          <div
            key={o.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-cancelled/30 bg-status-cancelled/[0.04] px-4 py-3 text-sm"
          >
            <div className="min-w-0">
              <Link
                href={`/admin/orders/${o.id}`}
                className="flex min-h-11 items-center font-medium underline decoration-border underline-offset-4 hover:decoration-foreground"
              >
                <span className="truncate">
                  {boothNameById.get(o.booth_id) ?? fallbackName}
                </span>
              </Link>
              <p className="font-mono text-xs text-muted-foreground">
                Stuck for {elapsedLabel(o.stuckForMs).replace(/ ago$/, "")}
              </p>
            </div>
            <OrderStatusBadge status={o.status} />
          </div>
        ))}
      </Paginated>
    </section>
  );
}
