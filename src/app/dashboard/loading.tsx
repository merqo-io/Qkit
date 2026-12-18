import { PageContainer } from "@merqo/ui";
import { BoardSkeleton } from "@/components/skeletons/board-skeleton";

// Next wraps this segment in a Suspense boundary keyed to this file: the
// layout header renders at once and this stands in for the live board. Nested
// dashboard routes ship their own loading.tsx so they do not flash a board.
export default function Loading() {
  return (
    <PageContainer width="full">
      <BoardSkeleton />
    </PageContainer>
  );
}
