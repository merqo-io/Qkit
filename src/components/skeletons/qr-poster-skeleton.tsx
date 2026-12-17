import { Skeleton } from "@merqo/ui/primitives";
import { CardSkeleton } from "./page-skeletons";

// Mirrors BoothQrPoster's narrow centred column. The cap lives here because
// dashboard loading.tsx files may not carry max-w classes.
export function QrPosterSkeleton() {
  return (
    <div className="mx-auto max-w-md space-y-6">
      <div className="flex justify-center rounded-xl border border-border bg-card p-6">
        <Skeleton className="size-56 rounded-2xl" />
      </div>
      <CardSkeleton lines={4} />
    </div>
  );
}
