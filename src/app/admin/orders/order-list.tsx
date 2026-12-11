import Link from "next/link";
import { EmptyState, formatMoney } from "@merqo/ui";
import { OrderStatusBadge } from "@/components/board/order-status-badge";
import { BOOTH_SEARCH_CAP, formatStamp } from "@/lib/admin/order-inspector";
import type { OrderListRow } from "@/lib/admin/order-inspector-queries";
import type { OrderStatus } from "@/lib/types";

export function OrderList({
  rows,
  searched,
  unsearchable,
  boothCapped = false,
}: {
  rows: OrderListRow[];
  searched: boolean;
  unsearchable: boolean;
  boothCapped?: boolean;
}) {
  return (
    <>
      {boothCapped && (
        <p className="text-sm font-semibold text-status-cancelled">
          More than {BOOTH_SEARCH_CAP} booths matched, refine your search.
        </p>
      )}
      <OrderRows rows={rows} searched={searched} unsearchable={unsearchable} />
    </>
  );
}

function OrderRows({
  rows,
  searched,
  unsearchable,
}: {
  rows: OrderListRow[];
  searched: boolean;
  unsearchable: boolean;
}) {
  if (unsearchable)
    return (
      <EmptyState
        size="compact"
        title="Search by order number or order id."
        description="Use the booth filter to search by booth name."
      />
    );
  if (rows.length === 0)
    return (
      <EmptyState
        size="compact"
        title={searched ? "No orders match." : "No orders yet."}
      />
    );
  return (
    <ul className="space-y-2">
      {rows.map((o) => (
        <li key={o.id}>
          <Link
            href={`/admin/orders/${o.id}`}
            className="flex min-h-11 flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm hover:bg-accent"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">
                {o.boothName} · #{o.order_number ?? "?"}
                {o.customerNumber !== null &&
                  o.customerNumber !== o.order_number && (
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      (customer sees #{o.customerNumber})
                    </span>
                  )}
              </p>
              <p className="font-mono text-xs text-muted-foreground">
                {formatStamp(o.created_at)} · {formatMoney(o.total_cents)} · pay{" "}
                {o.payment_status} · print {o.print_status}
              </p>
            </div>
            <OrderStatusBadge status={o.status as OrderStatus} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
