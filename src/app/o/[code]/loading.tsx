import { ListSkeleton } from "@merqo/ui";
import { Skeleton } from "@merqo/ui/primitives";

// Skeleton for the booth menu while the server fetches booth + stock. Shown on
// the QR-scan hot path, where event-site signal can be slow, so a shaped wait
// beats a white one.
export default function Loading() {
  return (
    <div className="mx-auto max-w-lg px-5 py-7">
      <Skeleton aria-hidden="true" className="mb-6 h-8 w-2/3 rounded-lg" />
      <Skeleton aria-hidden="true" className="mb-3 h-3 w-24 rounded" />
      <ListSkeleton rows={5} media actions />
    </div>
  );
}
