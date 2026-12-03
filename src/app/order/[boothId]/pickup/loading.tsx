import { Skeleton } from "@merqo/ui/primitives";

export default function Loading() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="flex min-h-screen items-center justify-center bg-background p-6"
    >
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="w-full max-w-md space-y-4">
        <Skeleton className="mx-auto h-7 w-1/2 rounded-lg" />
        <Skeleton className="h-12 w-full rounded-lg" />
      </div>
    </div>
  );
}
