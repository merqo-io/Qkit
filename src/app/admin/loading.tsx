import { Skeleton } from "@merqo/ui/primitives";
import { ADMIN_WIDTH } from "./page-width";

// For any staff page without a skeleton of its own, so it takes no page's shape.
export default function Loading() {
  return (
    <div
      role="status"
      aria-busy="true"
      className={`${ADMIN_WIDTH} space-y-8 px-5 py-7`}
    >
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="space-y-8">
        <Skeleton className="h-9 w-40 rounded-lg" />
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="space-y-3">
            <Skeleton className="h-5 w-40 rounded" />
            <div className="h-24 w-full rounded-xl border border-border bg-card" />
          </div>
        ))}
      </div>
    </div>
  );
}
