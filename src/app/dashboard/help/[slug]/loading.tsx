import { ReadableColumn } from "@/components/layout/readable-column";
import { PageContainer } from "@merqo/ui";
import { LoadingRegion } from "@/components/skeletons/loading-region";
import { Skeleton } from "@merqo/ui/primitives";

export default function Loading() {
  return (
    <PageContainer width="full">
      <LoadingRegion contentClassName="xl:grid xl:grid-cols-[minmax(0,1fr)_14rem] xl:gap-10">
        <ReadableColumn cap="article" className="min-w-0 space-y-6">
          <Skeleton className="h-9 w-36 rounded-lg" />
          <Skeleton className="h-10 w-3/4 rounded-lg" />
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-4 w-full rounded" />
          ))}
          <Skeleton className="h-4 w-2/3 rounded" />
        </ReadableColumn>
        <Skeleton className="hidden h-48 rounded-xl xl:block" />
      </LoadingRegion>
    </PageContainer>
  );
}
