import { LoadingRegion } from "@/components/skeletons/loading-region";
import { Skeleton } from "@merqo/ui/primitives";
import {
  PageHeaderSkeleton,
  RowListSkeleton,
} from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <LoadingRegion>
      <PageHeaderSkeleton />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Skeleton className="h-9 w-48 rounded-lg" />
        <Skeleton className="h-9 w-32 rounded-lg" />
      </div>
      <RowListSkeleton rows={6} rowClassName="h-20" />
    </LoadingRegion>
  );
}
