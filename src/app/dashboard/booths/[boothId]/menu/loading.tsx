import { PageContainer } from "@merqo/ui";
import { LoadingRegion } from "@/components/skeletons/loading-region";
import { Skeleton } from "@merqo/ui/primitives";
import {
  PageHeaderSkeleton,
  RowListSkeleton,
} from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <PageContainer width="full">
      <LoadingRegion>
        <PageHeaderSkeleton back />
        <div className="mb-5 flex items-center gap-2">
          <Skeleton className="h-9 w-24 rounded-full" />
          <Skeleton className="h-9 w-24 rounded-full" />
          <Skeleton className="h-9 w-28 rounded-full" />
        </div>
        <RowListSkeleton rows={5} rowClassName="h-20" />
      </LoadingRegion>
    </PageContainer>
  );
}
