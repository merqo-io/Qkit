import { LoadingRegion } from "@/components/skeletons/loading-region";
import { Skeleton } from "@merqo/ui/primitives";

export default function Loading() {
  return (
    <LoadingRegion contentClassName="xl:grid xl:grid-cols-[minmax(0,1fr)_14rem] xl:gap-10">
      <div className="min-w-0 max-w-3xl space-y-6">
        <Skeleton className="h-9 w-36 rounded-lg" />
        <Skeleton className="h-10 w-3/4 rounded-lg" />
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-4 w-full rounded" />
        ))}
        <Skeleton className="h-4 w-2/3 rounded" />
      </div>
      <Skeleton className="hidden h-48 rounded-xl xl:block" />
    </LoadingRegion>
  );
}
