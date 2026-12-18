import { ReadableColumn } from "@/components/layout/readable-column";
import { PageContainer } from "@merqo/ui";
import { LoadingRegion } from "@/components/skeletons/loading-region";
import { Skeleton } from "@merqo/ui/primitives";
import { CardSkeleton } from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <PageContainer width="full">
      <LoadingRegion className="block" contentClassName="space-y-10">
        <div className="space-y-4 rounded-2xl border border-border bg-card px-5 py-8 sm:px-8 sm:py-10">
          <Skeleton className="h-3 w-24 rounded" />
          <Skeleton className="h-9 w-full rounded-lg sm:w-72" />
          <ReadableColumn cap="search">
            <Skeleton className="h-11 w-full rounded-lg" />
          </ReadableColumn>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <CardSkeleton key={i} lines={1} />
          ))}
        </div>
      </LoadingRegion>
    </PageContainer>
  );
}
