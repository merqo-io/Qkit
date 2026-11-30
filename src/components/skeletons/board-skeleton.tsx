import { cn, Skeleton } from "@merqo/ui/primitives";
import { LoadingRegion } from "./loading-region";

const COLUMN_TICKETS = [3, 2, 2] as const;

function TicketSkeleton() {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-7 w-14 rounded" />
        <Skeleton className="h-5 w-20 rounded-full" />
      </div>
      <Skeleton className="h-4 w-2/3 rounded" />
      <Skeleton className="h-4 w-1/2 rounded" />
      <Skeleton className="h-11 w-full rounded-lg" />
    </div>
  );
}

/** Mirrors the vendor board: header, booth row, filter bar, then three columns at lg or a tab bar and one column below. */
export function BoardSkeleton() {
  return (
    <LoadingRegion>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2.5">
          <Skeleton className="h-3 w-24 rounded" />
          <Skeleton className="h-8 w-44 rounded-lg" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 w-32 rounded-full" />
          <Skeleton className="h-9 w-24 rounded-full" />
          <Skeleton className="h-9 w-28 rounded-full" />
        </div>
      </div>
      <Skeleton className="mb-6 h-11 w-full max-w-sm rounded-lg" />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Skeleton className="h-9 w-48 rounded-lg" />
        <Skeleton className="h-9 w-32 rounded-lg" />
      </div>
      <Skeleton className="mb-5 h-11 w-full rounded-full lg:hidden" />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        {COLUMN_TICKETS.map((count, col) => (
          <div
            key={col}
            data-testid="board-skeleton-column"
            className={cn("min-w-0", col > 0 && "hidden lg:block")}
          >
            <div className="mb-3 flex min-h-8 items-center">
              <Skeleton className="h-3 w-24 rounded" />
            </div>
            <div className="grid grid-cols-1 gap-3">
              {Array.from({ length: count }).map((_, i) => (
                <TicketSkeleton key={i} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}
