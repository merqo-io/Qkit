import { cn, Skeleton } from "@merqo/ui/primitives";

/** Eyebrow, title and optional back button and blurb, sized like the shared PageHeader. */
export function PageHeaderSkeleton({
  blurb = false,
  back = false,
  className,
}: {
  blurb?: boolean;
  back?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("mb-7 space-y-2.5", className)}>
      {back && <Skeleton className="mb-3 h-9 w-36 rounded-lg" />}
      <Skeleton className="h-3 w-24 rounded" />
      <Skeleton className="h-8 w-56 max-w-full rounded-lg" />
      {blurb && <Skeleton className="h-4 w-full max-w-md rounded" />}
    </div>
  );
}

export function CardSkeleton({
  lines = 2,
  className,
}: {
  lines?: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "space-y-3 rounded-xl border border-border bg-card p-4",
        className,
      )}
    >
      <Skeleton className="h-5 w-1/3 rounded" />
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton
          key={i}
          className={cn("h-4 rounded", i % 2 === 0 ? "w-2/3" : "w-1/2")}
        />
      ))}
    </div>
  );
}

/** A labelled field stack ending in a primary button, as the settings and booth forms lay out. */
export function FormSkeleton({
  fields = 4,
  className,
}: {
  fields?: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "space-y-5 rounded-xl border border-border bg-card p-5",
        className,
      )}
    >
      {Array.from({ length: fields }).map((_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-4 w-28 rounded" />
          <Skeleton className="h-11 w-full rounded-lg" />
        </div>
      ))}
      <Skeleton className="h-11 w-32 rounded-lg" />
    </div>
  );
}

export function RowListSkeleton({
  rows = 4,
  rowClassName = "h-16",
}: {
  rows?: number;
  rowClassName?: string;
}) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className={cn("w-full rounded-xl", rowClassName)} />
      ))}
    </div>
  );
}
