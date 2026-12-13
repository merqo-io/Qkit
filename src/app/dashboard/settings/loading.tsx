import { PageContainer } from "@merqo/ui";
import { LoadingRegion } from "@/components/skeletons/loading-region";
import {
  FormSkeleton,
  PageHeaderSkeleton,
} from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <PageContainer width="form">
      <LoadingRegion className="block" contentClassName="space-y-8">
        <PageHeaderSkeleton back blurb className="mb-8" />
        <FormSkeleton fields={4} />
      </LoadingRegion>
    </PageContainer>
  );
}
