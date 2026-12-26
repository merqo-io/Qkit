import type { createServiceClient } from "@/lib/supabase/server";

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

/**
 * The rules for writing PrintKit's verdict on an order's label, shared by its
 * callback and the board's repair so an older answer can never undo a newer
 * one. The caller may narrow the update further before selecting.
 *
 * `attemptAt` goes into a filter string, so it must already be validated as a
 * canonical UTC timestamp, which excludes filter punctuation.
 */
export function printStatusUpdate(
  supabase: ServiceClient,
  {
    orderId,
    status,
    attemptAt,
  }: { orderId: string; status: "printed" | "failed"; attemptAt: string },
) {
  return supabase
    .from("orders")
    .update({ print_status: status, print_status_updated_at: attemptAt })
    .eq("id", orderId)
    .or(
      [
        "print_status.in.(not_required,queued)",
        "print_status_updated_at.is.null",
        "print_status_updated_at.lt." + attemptAt,
        "and(print_status_updated_at.eq." +
          attemptAt +
          ",print_status.neq.printed)",
      ].join(","),
    );
}
