import { PageContainer } from "@merqo/ui";
import { LoadingRegion } from "@/components/skeletons/loading-region";
import { PageHeaderSkeleton } from "@/components/skeletons/page-skeletons";
import { QrPosterSkeleton } from "@/components/skeletons/qr-poster-skeleton";

export default function Loading() {
  return (
    <PageContainer width="form">
      <LoadingRegion>
        <PageHeaderSkeleton back />
        <QrPosterSkeleton />
      </LoadingRegion>
    </PageContainer>
  );
}
