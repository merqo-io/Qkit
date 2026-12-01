import { LoadingRegion } from "@/components/skeletons/loading-region";
import { Skeleton } from "@merqo/ui/primitives";
import {
  CardSkeleton,
  PageHeaderSkeleton,
} from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <LoadingRegion
      className="mx-auto block max-w-2xl"
      contentClassName="space-y-7"
    >
      <div className="flex items-end justify-between gap-3">
        <PageHeaderSkeleton className="mb-0" />
        <Skeleton className="h-8 w-20 rounded-full" />
      </div>
      <Skeleton className="h-10 w-full rounded-xl" />
      {Array.from({ length: 3 }).map((_, i) => (
        <CardSkeleton key={i} lines={3} />
      ))}
    </LoadingRegion>
  );
}
