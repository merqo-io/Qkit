import { Skeleton } from "@merqo/ui/primitives";
import { LoadingRegion } from "@/components/skeletons/loading-region";
import {
  CardSkeleton,
  PageHeaderSkeleton,
} from "@/components/skeletons/page-skeletons";
import { ADMIN_WIDTH } from "../page-width";

// The shared admin skeleton would jump on arrival; this one mirrors the NPS hero
// and its lists.
export default function Loading() {
  return (
    <LoadingRegion
      className={`${ADMIN_WIDTH} block px-5 py-7`}
      contentClassName="space-y-8"
    >
      <PageHeaderSkeleton className="mb-6" />
      <div className="space-y-4 rounded-xl border border-border bg-card px-6 pt-8 pb-5">
        <Skeleton className="h-3 w-56 rounded" />
        <Skeleton className="h-14 w-24 rounded-lg" />
        <Skeleton className="h-2.5 w-full rounded-full" />
      </div>
      <CardSkeleton lines={3} />
    </LoadingRegion>
  );
}
