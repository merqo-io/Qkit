import { PageContainer } from "@merqo/ui";
import { LoadingRegion } from "@/components/skeletons/loading-region";
import {
  CardSkeleton,
  PageHeaderSkeleton,
} from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <PageContainer width="full">
      <LoadingRegion>
        <PageHeaderSkeleton />
        <CardSkeleton />
        <CardSkeleton />
      </LoadingRegion>
    </PageContainer>
  );
}
