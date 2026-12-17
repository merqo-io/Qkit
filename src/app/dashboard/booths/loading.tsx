import { PageContainer } from "@merqo/ui";
import { LoadingRegion } from "@/components/skeletons/loading-region";
import {
  PageHeaderSkeleton,
  RowListSkeleton,
} from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <PageContainer width="full">
      <LoadingRegion>
        <PageHeaderSkeleton />
        <RowListSkeleton rows={3} rowClassName="h-24" />
      </LoadingRegion>
    </PageContainer>
  );
}
