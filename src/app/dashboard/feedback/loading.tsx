import { LoadingRegion } from "@/components/skeletons/loading-region";
import {
  FormSkeleton,
  PageHeaderSkeleton,
} from "@/components/skeletons/page-skeletons";

export default function Loading() {
  return (
    <LoadingRegion className="mx-auto block max-w-md space-y-6">
      <PageHeaderSkeleton blurb />
      <FormSkeleton fields={2} />
    </LoadingRegion>
  );
}
