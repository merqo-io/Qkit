"use server";

import { headers } from "next/headers";
// eslint-disable-next-line no-restricted-imports -- anonymous customer flow; the order token or booth id is the credential
import { createServiceClient } from "@/lib/supabase/server";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { boardSettingsSchema, parseOrderRef } from "@/lib/schemas";
import { ordersAheadOf, STALE_ORDER_VIEW_HOURS } from "@/lib/orders";
import { isMissingFunction } from "@/lib/supabase/is-missing-function";
import { estimateWaitSeconds, type StatsOrder } from "@/lib/stats";
import { readKeysetRows } from "@/lib/supabase/read-keyset";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import type { Database, OrderStatus, PaymentStatus } from "@/lib/types";
import { ARRIVAL_AFTER_PAYMENT } from "./order-status-copy";

// Active (non-terminal) statuses that occupy a spot in the live queue.
const ACTIVE_STATUSES: OrderStatus[] = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
];

// How many of the booth's most recent completed orders feed the rolling
// wait-time average — see docs/superpowers/specs/2026-07-18-live-wait-time-
// estimate-design.md for why a recent window, not the full history.
const RECENT_ORDER_LIMIT = 20;

/**
 * Customer-triggered arrival confirmation: flips a booth-gated order from
 * 'pending' to 'confirmed' when printing is enabled, leaving vendor Start
 * as the preparation trigger. Other booths still move to 'preparing'. Only an
 * order whose payment is verified, or that needs none, moves: a customer's
 * unverified "I've paid" must not get food made, and can still be undone.
 * Token-gated and rate-limited exactly like unclaimPayment
 * (payment-actions.ts) — both are unauthenticated, customer-initiated state
 * flips on the same order row.
 */
export async function confirmArrival(
  boothId: string,
  orderNumber: string,
  token: string,
): Promise<ActionResult> {
  const parsed = parseOrderRef(boothId, orderNumber, token);
  if (!parsed.ok)
    return fail(parsed.field === "booth" ? "Invalid booth" : "Invalid order");

  const supabase = await createServiceClient();

  // Throttle per IP+booth for the same reason as unclaimPayment's guard — small
  // sequential order numbers are easy to enumerate.
  const ip = clientIp(await headers());
  const allowed = await rateLimit(`arrival:${boothId}:${ip}`, 10, 60);
  if (!allowed) return fail("Too many attempts. Wait a moment.");

  // A booth can also land an order in 'pending' because it has no printer
  // connected (0086) — that's a vendor-accept gate, not an arrival gate, and
  // must not be self-servable by the customer.
  const { data: booth } = await supabase
    .from("booths")
    .select("requires_arrival_confirm, print_enabled")
    .eq("id", boothId)
    .maybeSingle();
  if (!booth?.requires_arrival_confirm)
    return fail("Could not start your order. Try again.");

  const { data: rows, error } = await supabase
    .from("orders")
    .update({
      status: booth.print_enabled ? "confirmed" : "preparing",
      arrived_at: new Date().toISOString(),
    })
    .eq("booth_id", boothId)
    .eq("order_number", orderNumber)
    .eq("access_token", token)
    .eq("status", "pending")
    // In the write's own filter, so a payment un-confirmed during the tap
    // cannot slip through.
    .in("payment_status", ["confirmed", "not_required"])
    .select("id");
  if (error) {
    console.error("confirmArrival failed", error.message);
    return fail("Could not start your order. Try again.");
  }
  if (rows && rows.length > 0) return ok();

  const { data: cur } = await supabase
    .from("orders")
    .select("status, payment_status")
    .eq("booth_id", boothId)
    .eq("order_number", orderNumber)
    .eq("access_token", token)
    .maybeSingle();
  return unmovedArrivalResult(cur);
}

/**
 * What to tell the customer when the arrival write matched no row. It
 * distinguishes a harmless double-tap (already preparing, as the vendor may
 * have hit "Start now" first) from a genuine problem: any non-pending,
 * non-cancelled status counts as already started (idempotent success); a
 * still-pending, cancelled, or missing order reports failure.
 */
function unmovedArrivalResult(
  cur: { status: OrderStatus; payment_status: PaymentStatus } | null,
): ActionResult {
  if (cur && cur.status !== "pending" && cur.status !== "cancelled")
    return ok();
  if (
    cur?.status === "pending" &&
    (cur.payment_status === "pending" || cur.payment_status === "claimed")
  )
    return fail(ARRIVAL_AFTER_PAYMENT);
  return fail("Could not start your order. Try again.");
}

export type WaitEstimate = {
  // null whenever there isn't enough recent history to trust a time-based
  // estimate — see estimateWaitSeconds's own minimum-sample-size guard. The
  // page falls back to `ordersAhead` (a queue-position label) instead of
  // showing nothing — see queuePositionLabel in @/lib/orders.
  seconds: number | null;
  ordersAhead: number;
};

export type OrderPoll = {
  status: OrderStatus;
  // undefined when no estimate was asked for, null when one could not be read.
  wait?: WaitEstimate | null;
};

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;
type OrderRef = { boothId: string; orderNumber: string; token: string };
type QueueRow = {
  id: string;
  status: OrderStatus;
  created_at: string;
  priority_bumped_at: string | null;
};
type RecentRow = Pick<StatsOrder, "status" | "created_at" | "ready_at">;
type EstimateInputs = {
  target: QueueRow;
  active: QueueRow[];
  recent: RecentRow[];
  board_settings: unknown;
};
type StatusRow = { status: OrderStatus } & Partial<EstimateInputs>;

/**
 * One poll of the status page: the order's status and, when asked, a live
 * "ready in ~N min" estimate. The page is poll-only by design (see
 * order-status-poller.tsx). The service client bypasses RLS (customers are
 * unauthenticated), and the token match is what authorizes the read
 * (booth_id + number aren't secret). Returns null when there is nothing to
 * say: invalid or unknown order, rate limited, or a failed read.
 *
 * Reads through the customer_order_status RPC (migration 0156), or table by
 * table on a database without it.
 */
export async function pollOrder(
  boothId: string,
  orderNumber: string,
  token: string,
  includeEstimate: boolean,
): Promise<OrderPoll | null> {
  if (!parseOrderRef(boothId, orderNumber, token).ok) return null;
  const withEstimate = includeEstimate === true;

  const supabase = await createServiceClient();

  // The token itself can't be brute-forced (122-bit random), but whoever
  // already holds one could script polling to amplify DB load. One tab polls
  // 12 times a minute, so this leaves room for several.
  const allowed = await rateLimit(`order-poll:${token}`, 90, 60);
  if (!allowed) return null;

  // An order nobody finished days ago is not "ahead of you".
  const activeSince = new Date(
    Date.now() - STALE_ORDER_VIEW_HOURS * 60 * 60_000,
  ).toISOString();
  const ref = { boothId, orderNumber, token };

  const args = {
    p_booth_id: boothId,
    p_order_number: orderNumber,
    p_token: token,
    p_include_estimate: withEstimate,
    p_active_since: activeSince,
  };
  const { data, error } = await supabase.rpc("customer_order_status", args);
  if (error) {
    if (isMissingFunction(error, "customer_order_status"))
      return pollTables(supabase, ref, withEstimate, activeSince);
    console.error("pollOrder failed", error.message);
    return withEstimate ? pollStatusAlone(supabase, args) : null;
  }

  const row = data as StatusRow | null;
  if (!row) return null;
  if (!withEstimate) return { status: row.status };
  return { status: row.status, wait: toEstimate(row as EstimateInputs) };
}

// The RPC reads status and estimate in one statement, so a failure in the
// estimate part (a timeout, say) would take a readable status with it.
async function pollStatusAlone(
  supabase: ServiceClient,
  args: Database["qkit"]["Functions"]["customer_order_status"]["Args"],
): Promise<OrderPoll | null> {
  const { data, error } = await supabase.rpc("customer_order_status", {
    ...args,
    p_include_estimate: false,
  });
  if (error) {
    console.error("pollOrder: status retry failed", error.message);
    return null;
  }
  const row = data as StatusRow | null;
  return row ? { status: row.status, wait: null } : null;
}

async function pollTables(
  supabase: ServiceClient,
  ref: OrderRef,
  withEstimate: boolean,
  activeSince: string,
): Promise<OrderPoll | null> {
  // maybeSingle (not single): a not-yet-readable / unknown order is a normal
  // null, not an error — only real DB/network failures should surface in logs.
  const { data: target, error } = await supabase
    .from("orders")
    .select("id, status, created_at, priority_bumped_at")
    .eq("booth_id", ref.boothId)
    .eq("order_number", ref.orderNumber)
    .eq("access_token", ref.token)
    .maybeSingle();
  if (error) console.error("pollOrder: order read failed", error.message);
  if (!target) return null;

  const poll: OrderPoll = { status: target.status };
  if (withEstimate) {
    const inputs = await readEstimateInputs(supabase, ref.boothId, activeSince);
    poll.wait = inputs && toEstimate({ target, ...inputs });
  }
  return poll;
}

async function readEstimateInputs(
  supabase: ServiceClient,
  boothId: string,
  activeSince: string,
): Promise<Omit<EstimateInputs, "target"> | null> {
  const activeQuery = supabase
    .from("orders")
    .select("id, status, created_at, priority_bumped_at")
    .eq("booth_id", boothId)
    .in("status", ACTIVE_STATUSES)
    .or("payment_status.neq.pending,source.neq.qr")
    .gte("created_at", activeSince)
    .order("id");
  let active;
  try {
    active = await readKeysetRows((afterId) => {
      if (afterId !== null) activeQuery.gt("id", afterId);
      return activeQuery.limit(1000);
    });
  } catch {
    console.error(
      "pollOrder: active read failed",
      "Could not load complete query results",
    );
    return null;
  }

  const { data: recent, error: recentError } = await supabase
    .from("orders")
    .select("status, created_at, ready_at")
    .eq("booth_id", boothId)
    .eq("status", "completed")
    .order("created_at", { ascending: false })
    .limit(RECENT_ORDER_LIMIT);
  if (recentError) {
    console.error("pollOrder: recent read failed", recentError.message);
    return null;
  }

  // Decorative: a failed read of the vendor's settings only means no fallback
  // prep time and the estimate defaulting to shown, never a lost estimate.
  let boardSettings: unknown = null;
  const { data: booth } = await supabase
    .from("booths")
    .select("vendor_id")
    .eq("id", boothId)
    .maybeSingle();
  if (booth?.vendor_id) {
    const { data: vendor } = await supabase
      .from("vendors")
      .select("board_settings")
      .eq("id", booth.vendor_id)
      .maybeSingle();
    boardSettings = vendor?.board_settings;
  }

  return {
    active: active ?? [],
    recent: recent ?? [],
    board_settings: boardSettings,
  };
}

/** Recent typical prep time times the orders ranked ahead of this one. */
function toEstimate(inputs: EstimateInputs): WaitEstimate {
  // The vendor's default_prep_minutes applies only when `recent` is too small
  // for estimateWaitSeconds to trust.
  let fallbackAvgSeconds: number | null = null;
  let showWaitEstimate = true;
  const settings = boardSettingsSchema.safeParse(inputs.board_settings);
  if (settings.success) {
    if (settings.data.default_prep_minutes !== null)
      fallbackAvgSeconds = settings.data.default_prep_minutes * 60;
    showWaitEstimate = settings.data.show_wait_estimate;
  }

  const ordersAhead = ordersAheadOf(inputs.active, inputs.target);
  // show_wait_estimate off means never a minute guess, even with plenty of
  // real data — the queue-position label (ordersAhead) is the only thing this
  // vendor wants shown. The estimate reads timings only, so totals and items
  // are never fetched.
  const seconds = showWaitEstimate
    ? estimateWaitSeconds(
        inputs.recent.map((r) => ({ ...r, total_cents: 0, items: [] })),
        ordersAhead,
        undefined,
        fallbackAvgSeconds,
      )
    : null;
  return { seconds, ordersAhead };
}
