import Link from "next/link";
import { EmptyState } from "@merqo/ui";
import { formatStamp } from "@/lib/admin/order-inspector";
import type { OpsEventView } from "@/lib/admin/ops-events-feed";

export function EventsFeed({ events }: { events: OpsEventView[] }) {
  if (events.length === 0)
    return (
      <EmptyState
        size="compact"
        title="No ops events in this window."
        description="Events are kept for 30 days."
      />
    );
  return (
    <ul className="space-y-2">
      {events.map((e) => (
        <li
          key={e.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm"
        >
          <div className="min-w-0">
            <p className="truncate font-medium">
              {e.kind} <span className="font-mono text-xs">{e.code}</span>
            </p>
            <p className="text-xs text-muted-foreground">
              <Link className="underline" href={`/admin/vendors/${e.vendorId}`}>
                {e.vendorName}
              </Link>
              {" · "}
              {e.orderHref ? (
                <Link className="underline" href={e.orderHref}>
                  View order
                </Link>
              ) : (
                <span className="font-mono">{e.ref}</span>
              )}
            </p>
          </div>
          <span className="font-mono text-xs text-muted-foreground">
            {formatStamp(e.at)}
          </span>
        </li>
      ))}
    </ul>
  );
}
