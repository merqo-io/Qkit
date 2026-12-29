import { AdminOverviewSkeleton } from "@merqo/ui";

// In the route group, so child pages without their own `loading.tsx` do not
// inherit the overview's shape.
export default function AdminOverviewLoading() {
  return <AdminOverviewSkeleton />;
}
