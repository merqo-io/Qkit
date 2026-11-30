import { QueueDisplaySkeleton } from "@/components/skeletons/queue-display-skeleton";

// The TV display is a dark multi-column screen, so the wait mirrors it. The
// order layout already provides <main>.
export default function Loading() {
  return <QueueDisplaySkeleton />;
}
