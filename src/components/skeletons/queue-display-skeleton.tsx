import { Skeleton } from "@merqo/ui/primitives";

/** Mirrors the TV queue display: title bar, perforation, Preparing and Ready columns and the ordering QR. */
export function QueueDisplaySkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="dark flex h-screen flex-col overflow-hidden bg-background px-8 py-8 text-foreground sm:px-12"
    >
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="contents">
        <div className="flex shrink-0 items-center justify-between gap-4">
          <Skeleton className="h-10 w-64 max-w-full rounded-lg" />
          <Skeleton className="h-11 w-28 rounded-lg" />
        </div>
        <div className="perforation my-6 shrink-0" />
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-8 max-sm:grid-rows-[minmax(0,1fr)_minmax(0,1fr)] sm:grid-cols-2 sm:gap-0 landscape:sm:grid-cols-[1fr_1fr_auto] portrait:sm:grid-rows-[minmax(0,1fr)_auto]">
          <div
            data-testid="queue-skeleton-column"
            className="flex min-h-0 flex-col"
          >
            <Skeleton className="mb-4 h-4 w-28 rounded" />
            <div className="flex flex-wrap content-start gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="size-24 rounded-2xl sm:size-28" />
              ))}
            </div>
          </div>
          <div
            data-testid="queue-skeleton-column"
            className="flex min-h-0 flex-col sm:border-l sm:border-dashed sm:border-border sm:pl-8"
          >
            <Skeleton className="mb-4 h-4 w-20 rounded" />
            <div className="flex flex-wrap content-start gap-6">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="size-24 rounded-2xl sm:size-28" />
              ))}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-center justify-center gap-3 sm:col-span-2 landscape:sm:col-span-1 landscape:sm:border-l landscape:sm:border-dashed landscape:sm:border-border landscape:sm:pl-8">
            <Skeleton className="h-8 w-40 rounded-lg" />
            <Skeleton className="size-40 rounded-2xl sm:size-48 2xl:size-64" />
          </div>
        </div>
      </div>
    </div>
  );
}
