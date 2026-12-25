import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { ABANDONED_PAYMENT_MS } from "@/lib/orders";
import { takeBackgroundLookup } from "@/lib/paykit/background-lookups";
import { cancelIfUnpaid } from "@/lib/paykit/cancel-unpaid";
import { nextTurns, passTurn } from "@/lib/paykit/late-turns";
import { rateLimit } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

// The row qkit.sweep_stale_orders reads (migration 0155): while it is fresh,
// the SQL sweep leaves unpaid orders to this route for 24 hours.
const JOB = "payment-check";
const CANDIDATE_LIMIT = 1_000;
const ORDERS_PER_RUN = 20;
// Below maxDuration, with room for the last lookup and the heartbeat.
const RUN_BUDGET_MS = 40_000;
// An order whose answer stays unknown is not asked about on every run.
const RECHECK_SECONDS = 600;

function bearerOk(request: Request, secret: string): boolean {
  const provided = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  );
}

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

// False means the database failed, so the run must not count as a heartbeat.
// Stopping on the lookup cap or the time budget still counts.
async function checkUnpaidOrders(supabase: ServiceClient): Promise<boolean> {
  const startedAt = Date.now();
  const cutoff = new Date(startedAt - ABANDONED_PAYMENT_MS).toISOString();
  const { data: orders, error } = await supabase
    .from("orders")
    .select("id, booth_id, created_at")
    .eq("payment_status", "pending")
    .eq("source", "qr")
    .eq("status", "pending")
    .lt("created_at", cutoff)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(CANDIDATE_LIMIT);
  if (error) {
    console.error("payment-check orders read failed", error.message);
    return false;
  }
  if (orders.length === 0) return true;

  const { data: booths, error: boothError } = await supabase
    .from("booths")
    .select("id, vendor_id")
    .in("id", [...new Set(orders.map((o) => o.booth_id))]);
  if (boothError) {
    console.error("payment-check booths read failed", boothError.message);
    return false;
  }
  const vendorOf = new Map(booths.map((b) => [b.id, b.vendor_id]));

  let checked = 0;
  let ok = true;
  // Oldest first, resuming after the last order reached: orders that stay
  // unknown would otherwise take every lookup again once they are due.
  for (const order of nextTurns(JOB, orders, orders.length)) {
    if (checked >= ORDERS_PER_RUN) break;
    if (Date.now() - startedAt > RUN_BUDGET_MS) break;
    const vendorId = vendorOf.get(order.booth_id);
    const due =
      vendorId !== undefined &&
      (await rateLimit(`payment-check-order:${order.id}`, 1, RECHECK_SECONDS));
    if (!due) {
      passTurn(JOB, order);
      continue;
    }
    if (!(await takeBackgroundLookup())) break;
    passTurn(JOB, order);
    checked += 1;
    const outcome = await cancelIfUnpaid(
      supabase,
      { id: order.id, vendorId },
      cutoff,
      null,
    );
    if (outcome === "error") ok = false;
  }
  return ok;
}

async function run() {
  try {
    const supabase = await createServiceClient();
    if (!(await checkUnpaidOrders(supabase))) return;
    const { error } = await supabase
      .from("job_heartbeats")
      .upsert({ job: JOB, last_ok_at: new Date().toISOString() });
    if (error) console.error("payment-check heartbeat failed", error.message);
  } catch (err) {
    console.error(
      "payment-check failed",
      err instanceof Error ? err.name : "unknown",
    );
  }
}

/**
 * Asks paykit about pay-first orders unpaid for over 30 minutes and cancels
 * those it holds no money for. Called every 5 minutes by
 * qkit.request_payment_check through pg_net, which does not wait long, so the
 * work runs after the 202.
 */
export function POST(request: Request): Response {
  const secret = process.env.QKIT_CRON_SECRET;
  if (!secret) return new Response(null, { status: 503 });
  if (!bearerOk(request, secret)) return new Response(null, { status: 401 });
  after(run);
  return new Response(null, { status: 202 });
}
