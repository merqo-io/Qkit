"use server";

import { after } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/supabase/get-user";
import { boardSettingsSchema } from "@/lib/schemas";
import { ABANDONED_PAYMENT_MS } from "@/lib/orders";
import { recordOrderStatusEvent } from "@/lib/audit";
import { reconcileOrder } from "@/lib/paykit/reconcile";
import {
  takeBackgroundLookup,
  takeLateBackgroundLookup,
} from "@/lib/paykit/background-lookups";
import { nextTurns, passTurn } from "@/lib/paykit/late-turns";
import { rateLimit } from "@/lib/rate-limit";
import { nudgeStockkitSales } from "@/lib/stockkit-nudge";

type ServerClient = Awaited<ReturnType<typeof createServerClient>>;

// One run per vendor per window, however many boards poll. A run starts no new
// paykit lookup after its budget, so it has finished before the next window.
const PAYKIT_RUN_WINDOW_SECONDS = 25;
const PAYKIT_RUN_BUDGET_MS = 20_000;
const PAYKIT_ORDERS_PER_RUN = 10;

// Reconcile skips an order checked this recently, so orders that stay unpaid
// or claimed cannot keep every other order out of the oldest ten.
const RECHECK_SECONDS = 120;
const RECONCILE_CANDIDATES = 50;
const RECONCILE_MIN_AGE_MS = 60_000;
// A same-day queue: without this bound, orders left claimed for days would
// fill the candidates and newer ones would never be read.
const RECONCILE_MAX_AGE_MS = 6 * 3_600_000;
// Walk-ups and completed orders have no customer waiting, and a cash walk-up
// stays pending for good: fewer lookups per run and a longer recheck keep them
// from using up the lookup cap that new orders and other vendors share.
const LATE_ORDERS_PER_RUN = 2;
const LATE_RECHECK_SECONDS = 600;
// All of the age window is read, so that each order can get a turn.
const LATE_CANDIDATES = 1_000;

// RLS also lets an admin read every vendor's rows, so ownership is filtered
// here and not left to the policies.
async function ownBoothIds(supabase: ServerClient, vendorId: string) {
  const { data, error } = await supabase
    .from("booths")
    .select("id")
    .eq("vendor_id", vendorId);
  if (error) console.error("ownBoothIds failed", error.message);
  return (data ?? []).map((b) => b.id);
}

/**
 * Auto-clear sweep: flips every 'ready' order older than the vendor's
 * configured ready_auto_clear_min (board_settings) to 'completed', except
 * orders of booths with self-checkout pickup (pickup_scan_enabled): those
 * are completed by the customer's scan of the QR their order page shows only
 * while 'ready', so clearing first would hide it. No id
 * param — bulk, RLS-scoped to the caller's own booths (orders_vendor_update)
 * exactly like every other mutation here. Called on a client poll (see
 * realtime-order-board.tsx), so an open board clears them promptly;
 * qkit.sweep_stale_orders (migration 0143) does the same on a schedule for
 * when no board is open. Returns void: this is a background
 * sweep the caller doesn't surface a toast for — a real failure is logged,
 * and the next poll simply retries.
 */
export async function sweepReadyOrders(): Promise<void> {
  const user = await getUser();
  if (!user) return;

  const supabase = await createServerClient();
  const { data: vendor } = await supabase
    .from("vendors")
    .select("board_settings")
    .eq("id", user.id)
    .maybeSingle();
  const settings = boardSettingsSchema.safeParse(vendor?.board_settings);
  const minutes = settings.success
    ? (settings.data.ready_auto_clear_min ?? null)
    : null;
  if (minutes === null) return;

  // PostgREST cannot filter an update on a joined table, so the booths to
  // sweep are resolved first.
  const { data: boothRows, error: boothError } = await supabase
    .from("booths")
    .select("id")
    .eq("pickup_scan_enabled", false);
  if (boothError) {
    console.error("sweepReadyOrders failed", boothError.message);
    return;
  }
  const boothIds = (boothRows ?? []).map((b) => b.id);
  if (boothIds.length === 0) return;

  const cutoff = new Date(Date.now() - minutes * 60_000).toISOString();
  const { data: swept, error } = await supabase
    .from("orders")
    .update({
      status: "completed",
      completed_at: new Date().toISOString(),
      auto_completed: true,
    })
    .eq("status", "ready")
    .in("booth_id", boothIds)
    .lt("ready_at", cutoff)
    .select("id");
  if (error) {
    console.error("sweepReadyOrders failed", error.message);
    return;
  }

  // Log the same real column transition each swept order just got, one
  // order_status_events row per order — no admin_audit entry here (this is
  // an automatic sweep, not a deliberate vendor decision, matching the
  // no-toast/logged-only failure handling this function already uses).
  for (const { id } of swept ?? []) {
    await recordOrderStatusEvent({
      order_id: id,
      from_status: "ready",
      to_status: "completed",
      actor: user.id,
    });
  }
  if (swept?.length) nudgeStockkitSales(user.id);
}

// Each order is cancelled straight after its own check, to keep the gap in
// which a payment can arrive short.
async function cancelUnpaid(supabase: ServerClient, vendorId: string) {
  const boothIds = await ownBoothIds(supabase, vendorId);
  if (boothIds.length === 0) return;
  const cutoff = new Date(Date.now() - ABANDONED_PAYMENT_MS).toISOString();
  const { data: candidates, error: readError } = await supabase
    .from("orders")
    .select("id")
    .in("booth_id", boothIds)
    .eq("payment_status", "pending")
    .eq("source", "qr")
    .eq("status", "pending")
    .lt("created_at", cutoff)
    .order("created_at", { ascending: true })
    .limit(PAYKIT_ORDERS_PER_RUN);
  if (readError) {
    console.error("sweepAbandonedPayments failed", readError.message);
    return;
  }

  const startedAt = Date.now();
  for (const { id } of candidates ?? []) {
    if (Date.now() - startedAt > PAYKIT_RUN_BUDGET_MS) return;
    if (!(await takeBackgroundLookup())) return;
    // A paid or claimed order was just recorded as such; an unknown one is
    // left for a later run.
    if ((await reconcileOrder(id, vendorId)) !== "unpaid") continue;

    const { data: swept, error } = await supabase
      .from("orders")
      .update({ status: "cancelled", cancel_reason: "unpaid" })
      .eq("id", id)
      .eq("payment_status", "pending")
      .eq("source", "qr")
      .eq("status", "pending")
      .lt("created_at", cutoff)
      .select("id");
    if (error) {
      console.error("sweepAbandonedPayments failed", error.message);
      return;
    }
    // Log the real column transition. No admin_audit entry: this is an
    // automatic sweep, not a deliberate vendor decision.
    if (!swept || swept.length === 0) continue;
    await recordOrderStatusEvent({
      order_id: id,
      from_status: "pending",
      to_status: "cancelled",
      actor: vendorId,
    });
  }
}

/**
 * Abandoned-payment sweep: cancels pending QR orders older than 30 minutes
 * that paykit holds no money for. No vendor setting gate: this is baseline
 * hygiene, not an opt-in preference. Called on a client poll (see
 * use-board-lifecycle.ts). qkit.sweep_stale_orders (scheduled by migration
 * 0097) cancels the same rows every 5 minutes, board open or not, and cannot
 * ask paykit. The work runs after the response, because the client sends Server Actions one at a time and a
 * slow paykit must not hold up a vendor's next tap.
 */
export async function sweepAbandonedPayments(): Promise<void> {
  const user = await getUser();
  if (!user) return;
  const allowed = await rateLimit(
    `paykit-sweep:${user.id}`,
    1,
    PAYKIT_RUN_WINDOW_SECONDS,
  );
  if (!allowed) return;

  const supabase = await createServerClient();
  after(() => cancelUnpaid(supabase, user.id));
}

// Every order that may still be owed a payment callback. A walk-up is read
// whether it was paid through paykit or in cash: qkit stores the same row for
// both, and only paykit's answer tells them apart.
function awaitingPayment(supabase: ServerClient, boothIds: string[]) {
  return supabase
    .from("orders")
    .select("id, status, payment_status, created_at")
    .in("booth_id", boothIds)
    .in("payment_status", ["claimed", "pending"])
    .gt("created_at", new Date(Date.now() - RECONCILE_MAX_AGE_MS).toISOString())
    .lt(
      "created_at",
      new Date(Date.now() - RECONCILE_MIN_AGE_MS).toISOString(),
    );
}

// False ends the run: its time or a lookup cap is used up.
async function checkOrders(
  candidates: { id: string }[],
  vendorId: string,
  run: {
    startedAt: number;
    limit: number;
    recheckKey: string;
    recheckSeconds: number;
    take: () => Promise<boolean>;
    passed?: (id: string) => void;
  },
): Promise<boolean> {
  let checked = 0;
  for (const { id } of candidates) {
    if (checked >= run.limit) return true;
    if (Date.now() - run.startedAt > PAYKIT_RUN_BUDGET_MS) return false;
    const due = await rateLimit(
      `${run.recheckKey}:${id}`,
      1,
      run.recheckSeconds,
    );
    if (!due) {
      run.passed?.(id);
      continue;
    }
    if (!(await run.take())) return false;
    run.passed?.(id);
    checked += 1;
    await reconcileOrder(id, vendorId);
  }
  return true;
}

async function reconcileAwaiting(supabase: ServerClient, vendorId: string) {
  const boothIds = await ownBoothIds(supabase, vendorId);
  if (boothIds.length === 0) return;
  const startedAt = Date.now();
  const { data: open, error } = await awaitingPayment(supabase, boothIds)
    .eq("source", "qr")
    .not("status", "in", "(cancelled,completed)")
    // The enum sorts pending before claimed: a customer whose claim was lost
    // is waiting, and a line of claimed orders must not keep it from being read.
    .order("payment_status", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(RECONCILE_CANDIDATES);
  if (error) {
    console.error("reconcilePayments failed", error.message);
    return;
  }
  const more = await checkOrders(open ?? [], vendorId, {
    startedAt,
    limit: PAYKIT_ORDERS_PER_RUN,
    recheckKey: "paykit-reconcile-order",
    recheckSeconds: RECHECK_SECONDS,
    take: takeBackgroundLookup,
  });
  if (!more) return;

  // A separate query, so these never take a place among the open QR orders.
  // Nothing in a walk-up's row shows whether paykit can hold a payment for it,
  // so none can be left out.
  const { data: late, error: lateError } = await awaitingPayment(
    supabase,
    boothIds,
  )
    .neq("status", "cancelled")
    .or("source.eq.walkup,status.eq.completed")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(LATE_CANDIDATES);
  if (lateError) {
    console.error("reconcilePayments failed", lateError.message);
    return;
  }
  await checkLateOrders(late ?? [], vendorId, startedAt);
}

type LateOrder = {
  id: string;
  status: string;
  payment_status: string;
  created_at: string;
};

// Two lanes, so a day of cash walk-ups cannot make a completed or claimed
// order wait for its turn: each takes one lookup a run, or both when the other
// is empty.
async function checkLateOrders(
  late: LateOrder[],
  vendorId: string,
  startedAt: number,
) {
  const first: LateOrder[] = [];
  const rest: LateOrder[] = [];
  for (const order of late) {
    const ahead =
      order.status === "completed" || order.payment_status === "claimed";
    (ahead ? first : rest).push(order);
  }
  const lanes = [
    { name: `${vendorId}:first`, orders: first, other: rest },
    { name: `${vendorId}:rest`, orders: rest, other: first },
  ];
  for (const { name, orders, other } of lanes) {
    const count =
      other.length === 0 ? LATE_ORDERS_PER_RUN : LATE_ORDERS_PER_RUN / 2;
    const turns = nextTurns(name, orders, count);
    const more = await checkOrders(turns, vendorId, {
      startedAt,
      limit: count,
      recheckKey: "paykit-reconcile-late",
      recheckSeconds: LATE_RECHECK_SECONDS,
      take: async () =>
        (await takeLateBackgroundLookup()) && (await takeBackgroundLookup()),
      passed: (id) => {
        const order = turns.find((o) => o.id === id);
        if (order) passTurn(name, order);
      },
    });
    if (!more) return;
  }
}

/**
 * Repairs a lost paykit callback: reads paykit for the signed-in vendor's
 * orders still awaiting payment (open QR orders first, then walk-ups and
 * completed orders) and applies what it holds. Called on the board's sweep
 * poll; the work runs after the response, like the sweep above.
 */
export async function reconcilePayments(): Promise<void> {
  const user = await getUser();
  if (!user) return;
  const allowed = await rateLimit(
    `paykit-reconcile:${user.id}`,
    1,
    PAYKIT_RUN_WINDOW_SECONDS,
  );
  if (!allowed) return;

  const supabase = await createServerClient();
  after(() => reconcileAwaiting(supabase, user.id));
}

const DEFAULT_PENDING_EXPIRE_MIN = 30;

// Reads this one key on its own so an unrelated malformed board setting cannot
// switch expiry off. Missing means the default, null or anything out of range
// means off, matching the SQL sweep.
function parsePendingExpireMin(raw: unknown): number | null {
  if (raw === undefined) return DEFAULT_PENDING_EXPIRE_MIN;
  if (typeof raw !== "number" || !Number.isInteger(raw)) return null;
  return raw >= 5 && raw <= 240 ? raw : null;
}

/**
 * Pending-expiry sweep: cancels pay-at-counter QR orders nobody accepted
 * within the vendor's board_settings.pending_expire_min, recording
 * cancel_reason 'expired'. Walk-up orders are never touched (the vendor
 * entered them at the counter), and null turns the sweep off. Mirrors the
 * expiry branch of qkit.sweep_stale_orders (migration 0143) for an open
 * board; RLS-scoped to the caller's own booths. Returns void: a failure is
 * logged and the next poll retries.
 */
export async function sweepExpiredPendingOrders(): Promise<void> {
  const user = await getUser();
  if (!user) return;

  const supabase = await createServerClient();
  const { data: vendor } = await supabase
    .from("vendors")
    .select("board_settings")
    .eq("id", user.id)
    .maybeSingle();
  const raw: unknown = (
    vendor?.board_settings as Record<string, unknown> | null
  )?.pending_expire_min;
  const minutes = parsePendingExpireMin(raw);
  if (minutes === null) return;

  const cutoff = new Date(Date.now() - minutes * 60_000).toISOString();
  const { data: swept, error } = await supabase
    .from("orders")
    .update({ status: "cancelled", cancel_reason: "expired" })
    .eq("status", "pending")
    .eq("payment_status", "not_required")
    .eq("source", "qr")
    .lt("created_at", cutoff)
    .select("id");
  if (error) {
    console.error("sweepExpiredPendingOrders failed", error.message);
    return;
  }

  for (const { id } of swept ?? []) {
    await recordOrderStatusEvent({
      order_id: id,
      from_status: "pending",
      to_status: "cancelled",
      actor: user.id,
    });
  }
}
