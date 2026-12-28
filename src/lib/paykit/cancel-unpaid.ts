// Not a "use server" file, for the reason at the top of reconcile.ts: it
// cancels orders for whichever vendor it is given.

import { recordOrderStatusEvent } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";
import type { createServerClient } from "@/lib/supabase/server";
import {
  backgroundLookupState,
  takeBackgroundLookupState,
} from "./background-lookups";
import { reconcileOrder } from "./reconcile";

type OrdersClient = Pick<
  Awaited<ReturnType<typeof createServerClient>>,
  "from"
>;

/** "kept" covers paid, claimed, unknown and an order that moved on meanwhile. */
export type UnpaidOutcome = "cancelled" | "kept" | "error";

/**
 * The one way the app cancels a pay-first order for non-payment: paykit is
 * asked first, and the cancel is written only if the order is still an
 * untouched unpaid QR order older than `cutoff`. Each order is cancelled
 * straight after its own check, to keep the gap in which a payment can arrive
 * short. `actor` is null when no person asked for it.
 */
export async function cancelIfUnpaid(
  supabase: OrdersClient,
  order: { id: string; vendorId: string },
  cutoff: string,
  actor: string | null,
): Promise<UnpaidOutcome> {
  // A paid or claimed order was just recorded as such; an unknown one is left
  // for a later run.
  if ((await reconcileOrder(order.id, order.vendorId)) !== "unpaid")
    return "kept";

  const { data: swept, error } = await supabase
    .from("orders")
    .update({ status: "cancelled", cancel_reason: "unpaid" })
    .eq("id", order.id)
    .eq("payment_status", "pending")
    .eq("source", "qr")
    .eq("status", "pending")
    .lt("created_at", cutoff)
    .select("id");
  if (error) {
    console.error("unpaid order cancel failed", error.message);
    return "error";
  }
  if (!swept || swept.length === 0) return "kept";
  // Log the real column transition. No admin_audit entry: this is an
  // automatic sweep, not a deliberate vendor decision.
  await recordOrderStatusEvent({
    order_id: order.id,
    from_status: "pending",
    to_status: "cancelled",
    actor,
  });
  return "cancelled";
}

// An order whose answer stays unknown is not asked about on every run. The
// board sweep and the scheduled check share the key, so they do not both ask.
const RECHECK_SECONDS = 600;

const dueForCheck = (orderId: string) =>
  rateLimit(`paykit-unpaid-check:${orderId}`, 1, RECHECK_SECONDS);

type Turn = { id: string; vendorId: string };

/**
 * Runs cancelIfUnpaid over `orders` in turn: those asked about lately are
 * skipped, at most `limit` are looked up, and the run ends on the shared lookup
 * cap or the time budget. False means the database or the limiter failed.
 */
export async function cancelUnpaidInTurn<T extends Turn>(
  supabase: OrdersClient,
  orders: T[],
  run: {
    cutoff: string;
    actor: string | null;
    limit: number;
    startedAt: number;
    budgetMs: number;
    passed?: (order: T) => void;
  },
): Promise<boolean> {
  if (orders.length === 0) return true;
  // The cap is looked at before an order's recheck window is claimed, so one
  // the cap refuses is still due next run. A cap filled by another caller
  // between the look and the take costs that one order a window.
  let cap = await backgroundLookupState();
  let checked = 0;
  for (const order of orders) {
    if (cap !== "open" || checked >= run.limit) break;
    if (Date.now() - run.startedAt > run.budgetMs) break;
    if (!(await dueForCheck(order.id))) {
      run.passed?.(order);
      continue;
    }
    cap = await takeBackgroundLookupState();
    if (cap !== "open") break;
    run.passed?.(order);
    checked += 1;
    const outcome = await cancelIfUnpaid(
      supabase,
      order,
      run.cutoff,
      run.actor,
    );
    if (outcome === "error") return false;
    if (checked < run.limit) cap = await backgroundLookupState();
  }
  return cap !== "error";
}
