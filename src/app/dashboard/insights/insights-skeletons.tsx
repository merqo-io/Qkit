import { Skeleton, cn } from "@merqo/ui/primitives";
import { LoadingRegion } from "@/components/skeletons/loading-region";

const GROUP = "overflow-hidden rounded-xl border border-border bg-card";

function GroupRows({
  count,
  rowClassName,
}: {
  count: number;
  rowClassName: string;
}) {
  return (
    <div className={GROUP}>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className={cn(
            "flex items-center gap-3 border-t border-border px-4 py-2.5 first:border-t-0",
            rowClassName,
          )}
        >
          <Skeleton className="h-4 w-1/3 rounded" />
          <Skeleton className="ml-auto h-4 w-16 rounded" />
        </div>
      ))}
    </div>
  );
}

/** Mirrors Overview: date button, money figure, comparison line, tab bar, list group. */
export function OverviewSkeleton() {
  return (
    <LoadingRegion className="block" contentClassName="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Skeleton className="-ml-2.5 h-8 w-36 rounded-lg pointer-coarse:h-11" />
        <div className="flex flex-col gap-1">
          <Skeleton className="h-9 w-44 rounded-lg" />
          <Skeleton className="mt-1 h-5 w-72 max-w-full rounded" />
        </div>
      </div>
      <div>
        <Skeleton className="h-9 w-full rounded-lg pointer-coarse:h-11" />
        <div className="mt-4">
          <GroupRows count={5} rowClassName="min-h-15" />
        </div>
      </div>
    </LoadingRegion>
  );
}

/** Mirrors History: toolbar row, filter chips, a day header and statement rows. */
export function HistorySkeleton() {
  return (
    <LoadingRegion className="block" contentClassName="block">
      <div className="mb-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-11 w-full rounded-lg sm:max-w-xs sm:flex-1" />
          <Skeleton className="h-11 flex-1 rounded-lg sm:w-32 sm:flex-none" />
          <Skeleton className="h-11 flex-1 rounded-lg sm:w-36 sm:flex-none" />
          <Skeleton className="h-11 w-28 shrink-0 rounded-lg" />
        </div>
        <Skeleton className="h-9 w-full max-w-md rounded-lg pointer-coarse:h-11" />
      </div>
      <div className="flex items-baseline justify-between gap-3 px-1 pb-1.5">
        <Skeleton className="h-3 w-24 rounded" />
        <Skeleton className="h-4 w-36 rounded" />
      </div>
      <GroupRows count={6} rowClassName="min-h-14" />
    </LoadingRegion>
  );
}
