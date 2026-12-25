import { PageContainer } from "@merqo/ui";
import { LoadingRegion } from "@/components/skeletons/loading-region";
import {
  CardSkeleton,
  PageHeaderSkeleton,
} from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <PageContainer width="full">
      <LoadingRegion className="block" contentClassName="space-y-8">
        <PageHeaderSkeleton back className="mb-8" />
        <CardSkeleton lines={2} />
        <CardSkeleton lines={3} />
      </LoadingRegion>
    </PageContainer>
  );
}
