import { PageContainer } from "@merqo/ui";
import { Skeleton } from "@merqo/ui/primitives";
import { PageHeaderSkeleton } from "@/components/skeletons/page-skeletons";
import { LoadingRegion } from "@/components/skeletons/loading-region";

export default function Loading() {
  return (
    <PageContainer width="full">
      <PageHeaderSkeleton />
      <LoadingRegion className="block" contentClassName="flex flex-col gap-4">
        <Skeleton className="h-9 w-full rounded-lg pointer-coarse:h-11" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </LoadingRegion>
    </PageContainer>
  );
}
