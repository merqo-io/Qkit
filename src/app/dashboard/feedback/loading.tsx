import { PageContainer } from "@merqo/ui";
import { LoadingRegion } from "@/components/skeletons/loading-region";
import {
  FormSkeleton,
  PageHeaderSkeleton,
} from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <PageContainer width="form">
      <LoadingRegion className="block" contentClassName="space-y-6">
        <PageHeaderSkeleton blurb className="mb-6" />
        <FormSkeleton fields={2} />
      </LoadingRegion>
    </PageContainer>
  );
}
