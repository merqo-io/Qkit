import { LoadingRegion } from "@/components/skeletons/loading-region";
import {
  FormSkeleton,
  PageHeaderSkeleton,
} from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <LoadingRegion className="mx-auto block max-w-lg space-y-8 md:max-w-4xl">
      <PageHeaderSkeleton back blurb className="mb-8" />
      <FormSkeleton fields={4} />
    </LoadingRegion>
  );
}
