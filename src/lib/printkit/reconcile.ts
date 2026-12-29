import {
  createServiceClient,
  type createServerClient,
} from "@/lib/supabase/server";
import { printStatusUpdate } from "./apply-status";
import { getPrintJobStatuses } from "./client";

type ServerClient = Awaited<ReturnType<typeof createServerClient>>;
type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;
type Answer = Extract<
  Awaited<ReturnType<typeof getPrintJobStatuses>>,
  { ok: true }
>["data"]["orders"][number];

// The callback normally lands within this, so a younger ticket is not stuck.
const MIN_QUEUED_AGE_MS = 2 * 60_000;
const MAX_ORDER_AGE_MS = 24 * 3_600_000;
// The most PrintKit accepts in one call.
const BATCH_SIZE = 20;

type Candidate = { id: string; print_status_updated_at: string | null };

async function stuckOrders(
  supabase: ServerClient,
  vendorId: string,
): Promise<Candidate[]> {
  // RLS also lets an admin read every vendor's rows, so ownership is filtered
  // here and not left to the policies.
  const { data: booths, error: boothError } = await supabase
    .from("booths")
    .select("id")
    .eq("vendor_id", vendorId);
  if (boothError) {
    console.error("reconcilePrintStatuses failed", boothError.message);
    return [];
  }
  if (!booths || booths.length === 0) return [];

  const stale = new Date(Date.now() - MIN_QUEUED_AGE_MS).toISOString();
  const { data, error } = await supabase
    .from("orders")
    .select("id, print_status_updated_at")
    .in(
      "booth_id",
      booths.map((b) => b.id),
    )
    .eq("print_status", "queued")
    .or(
      `print_status_updated_at.lt.${stale},and(print_status_updated_at.is.null,created_at.lt.${stale})`,
    )
    .not("status", "in", "(cancelled,completed)")
    .gt("created_at", new Date(Date.now() - MAX_ORDER_AGE_MS).toISOString())
    .order("created_at", { ascending: true })
    .limit(BATCH_SIZE);
  if (error) {
    console.error("reconcilePrintStatuses failed", error.message);
    return [];
  }
  return data ?? [];
}

function answerUpdate(
  service: ServiceClient,
  orderId: string,
  answer: Answer & { status: "printed" | "failed" | "unknown" },
) {
  const orders = () => service.from("orders");
  // PrintKit holds no job, so the vendor needs the reprint button, which
  // creates one. A job created later reports a later attempt and still applies.
  if (answer.status === "unknown")
    return orders()
      .update({
        print_status: "failed",
        print_status_updated_at: new Date().toISOString(),
      })
      .eq("id", orderId);
  // With no attempt time, the stored one is left: a time of our own could make
  // the real callback look older than this write.
  if (answer.attempt_at === null)
    return orders().update({ print_status: answer.status }).eq("id", orderId);
  return printStatusUpdate(service, {
    orderId,
    status: answer.status,
    attemptAt: answer.attempt_at,
  });
}

/**
 * Repairs a lost PrintKit callback: asks about the vendor's labels still shown
 * as queued and writes what PrintKit holds. `supabase` is the signed-in
 * client, which establishes ownership before the service client writes.
 */
export async function reconcileQueuedPrints(
  supabase: ServerClient,
  vendorId: string,
): Promise<void> {
  const candidates = await stuckOrders(supabase, vendorId);
  if (candidates.length === 0) return;

  const result = await getPrintJobStatuses(
    vendorId,
    candidates.map((c) => c.id),
  );
  if (!result.ok) {
    console.error(
      "reconcilePrintStatuses: status lookup failed",
      result.status,
    );
    return;
  }

  const asked = new Map(candidates.map((c) => [c.id, c]));
  const service = await createServiceClient();
  for (const answer of result.data.orders) {
    const candidate = asked.get(answer.source_ref);
    const { status } = answer;
    if (!candidate || status === "queued") continue;
    // A label can be requeued while the request is in flight, and this answer
    // is then about the older attempt: write only if the row is as it was read.
    const update = answerUpdate(service, candidate.id, {
      ...answer,
      status,
    }).eq("print_status", "queued");
    const { error } = await (candidate.print_status_updated_at === null
      ? update.is("print_status_updated_at", null)
      : update.eq(
          "print_status_updated_at",
          candidate.print_status_updated_at,
        ));
    if (error) {
      console.error("reconcilePrintStatuses failed", error.message);
      return;
    }
  }
}
