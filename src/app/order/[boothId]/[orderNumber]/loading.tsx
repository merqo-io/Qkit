import { ThemedTicket } from "@/components/widgets/ticket";
import { Skeleton } from "@merqo/ui/primitives";

// Skeleton for the order-status ticket while the server reads the order. The
// theme is not known yet, so it takes the Clean shape.
export default function Loading() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-sm flex-col px-5 pt-4 pb-5">
      <ThemedTicket
        theme="clean"
        top={
          <div className="space-y-4 px-[18px] pt-3.5">
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-16 w-36 rounded-lg" />
              <Skeleton className="h-12 w-24 rounded" />
            </div>
            <Skeleton className="h-12 w-full rounded" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        }
        bottom={
          <div className="space-y-2 px-[18px] py-3.5">
            <Skeleton className="h-4 w-full rounded" />
            <Skeleton className="h-4 w-2/3 rounded" />
          </div>
        }
      />
    </div>
  );
}
