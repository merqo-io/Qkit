"use server";

import { createServerClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/supabase/get-user";
import { boardSettingsSchema } from "@/lib/schemas";
import { ABANDONED_PAYMENT_MS } from "@/lib/orders";
import { recordOrderStatusEvent } from "@/lib/audit";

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
}

/**
 * Abandoned-payment sweep: cancels every pending QR order older than 30
 * minutes. No vendor setting gate — this is baseline hygiene, not an opt-in
 * preference. No id param — bulk, RLS-scoped to the caller's own booths
 * (orders_vendor_update) exactly like every other mutation here. Called on a
 * client poll (realtime-order-board.tsx), so an open board clears them
 * promptly; qkit.sweep_stale_orders (migration 0143) does the same on a
 * schedule for when no board is open. Returns void: this is a
 * background sweep the caller doesn't surface a toast for — a real failure is
 * logged, and the next poll simply retries.
 */
export async function sweepAbandonedPayments(): Promise<void> {
  const user = await getUser();
  if (!user) return;

  const supabase = await createServerClient();
  const cutoff = new Date(Date.now() - ABANDONED_PAYMENT_MS).toISOString();

  const { data: swept, error } = await supabase
    .from("orders")
    .update({ status: "cancelled", cancel_reason: "unpaid" })
    .eq("payment_status", "pending")
    .eq("source", "qr")
    .eq("status", "pending")
    .lt("created_at", cutoff)
    .select("id");
  if (error) {
    console.error("sweepAbandonedPayments failed", error.message);
    return;
  }

  // Log the same real column transition each swept order just got, one
  // order_status_events row per order — no admin_audit entry here (this is
  // an automatic sweep, not a deliberate vendor decision, matching the
  // no-toast/logged-only failure handling this function already uses).
  for (const { id } of swept ?? []) {
    await recordOrderStatusEvent({
      order_id: id,
      from_status: "pending",
      to_status: "cancelled",
      actor: user.id,
    });
  }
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
