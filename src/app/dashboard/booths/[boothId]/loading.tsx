import { PageContainer } from "@merqo/ui";
import { LoadingRegion } from "@/components/skeletons/loading-region";
import {
  FormSkeleton,
  PageHeaderSkeleton,
} from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <PageContainer width="form">
      <LoadingRegion className="block">
        <PageHeaderSkeleton back />
        <FormSkeleton fields={5} />
      </LoadingRegion>
    </PageContainer>
  );
}
