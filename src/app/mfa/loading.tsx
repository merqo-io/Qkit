import { Skeleton } from "@merqo/ui/primitives";

// Same centred card as the real page so the verify form drops in place while
// the MFA and admin checks resolve.
export default function Loading() {
  return (
    <main
      role="status"
      aria-busy="true"
      className="flex min-h-screen items-center justify-center p-5"
    >
      <span className="sr-only">Loading</span>
      <div
        aria-hidden="true"
        className="w-full max-w-md rounded-2xl border bg-card px-7 py-10 shadow-sm"
      >
        <Skeleton className="h-5 w-24 rounded" />
        <Skeleton className="mt-6 h-8 w-2/3 rounded-lg" />
        <div className="mt-6 space-y-3">
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-11 w-full rounded-lg" />
        </div>
      </div>
    </main>
  );
}
