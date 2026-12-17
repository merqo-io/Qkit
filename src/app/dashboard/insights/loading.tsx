import { PageContainer } from "@merqo/ui";
import { PageHeaderSkeleton } from "@/components/skeletons/page-skeletons";
import { OverviewSkeleton } from "./insights-skeletons";

export default function Loading() {
  return (
    <PageContainer width="full">
      <PageHeaderSkeleton />
      <OverviewSkeleton />
    </PageContainer>
  );
}
