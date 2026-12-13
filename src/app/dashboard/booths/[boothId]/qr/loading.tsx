import { PageContainer } from "@merqo/ui";
import { LoadingRegion } from "@/components/skeletons/loading-region";
import { Skeleton } from "@merqo/ui/primitives";
import {
  CardSkeleton,
  PageHeaderSkeleton,
} from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <PageContainer width="full">
      <LoadingRegion>
        <PageHeaderSkeleton back />
        <div className="grid gap-6 md:grid-cols-2">
          <div className="flex justify-center rounded-xl border border-border bg-card p-6">
            <Skeleton className="size-56 rounded-2xl" />
          </div>
          <CardSkeleton lines={4} />
        </div>
      </LoadingRegion>
    </PageContainer>
  );
}
