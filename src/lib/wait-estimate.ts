// Server only: reads with the service-role client. The one wait calculation
// behind the order status page and the customer menu.
import { createServiceClient } from "@/lib/supabase/server";
import { boardSettingsSchema } from "@/lib/schemas";
import {
  estimateRangeLabel,
  ordersAheadOf,
  STALE_ORDER_VIEW_HOURS,
} from "@/lib/orders";
import { estimateWaitSeconds, type StatsOrder } from "@/lib/stats";
import { readKeysetRows } from "@/lib/supabase/read-keyset";
import { withDeadline } from "@/lib/deadline";
import type { OrderStatus } from "@/lib/types";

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

// An order being placed now queues behind every order already waiting, and a
// far-future time keeps that true however the server and database clocks differ.
const NEWCOMER: QueueRow = {
  id: "",
  status: "pending",
  created_at: "9999-12-31T00:00:00.000Z",
  priority_bumped_at: null,
};

export type WaitEstimate = {
  // null when there isn't enough recent history for a time estimate yet — the
  // page falls back to `ordersAhead` (a queue-position label) instead of
  // showing nothing — see queuePositionLabel in @/lib/orders.
  seconds: number | null;
  ordersAhead: number;
};

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;
type QueueRow = {
  id: string;
  status: OrderStatus;
  created_at: string;
  priority_bumped_at: string | null;
};
type RecentRow = Pick<StatsOrder, "status" | "created_at" | "ready_at">;
export type EstimateInputs = {
  target: QueueRow;
  active: QueueRow[];
  recent: RecentRow[];
  board_settings: unknown;
};

/** An order nobody finished days ago is not "ahead of you". */
export function activeOrdersSince(): string {
  return new Date(
    Date.now() - STALE_ORDER_VIEW_HOURS * 60 * 60_000,
  ).toISOString();
}

async function readActive(
  supabase: ServiceClient,
  boothId: string,
  activeSince: string,
): Promise<QueueRow[] | null> {
  const activeQuery = supabase
    .from("orders")
    .select("id, status, created_at, priority_bumped_at")
    .eq("booth_id", boothId)
    .in("status", ACTIVE_STATUSES)
    .or("payment_status.neq.pending,source.neq.qr")
    .gte("created_at", activeSince)
    .order("id");
  try {
    const active = await readKeysetRows((afterId) => {
      if (afterId !== null) activeQuery.gt("id", afterId);
      return activeQuery.limit(1000);
    });
    return active ?? [];
  } catch {
    console.error(
      "wait estimate: active read failed",
      "Could not load complete query results",
    );
    return null;
  }
}

async function readRecent(
  supabase: ServiceClient,
  boothId: string,
): Promise<RecentRow[] | null> {
  const { data, error } = await supabase
    .from("orders")
    .select("status, created_at, ready_at")
    .eq("booth_id", boothId)
    .eq("status", "completed")
    .order("created_at", { ascending: false })
    .limit(RECENT_ORDER_LIMIT);
  if (error) {
    console.error("wait estimate: recent read failed", error.message);
    return null;
  }
  return data ?? [];
}

async function readBoardSettings(
  supabase: ServiceClient,
  boothId: string,
): Promise<{ value: unknown; failed: boolean }> {
  const booth = await supabase
    .from("booths")
    .select("vendor_id")
    .eq("id", boothId)
    .maybeSingle();
  if (!booth.data?.vendor_id)
    return { value: null, failed: Boolean(booth.error) };
  const vendor = await supabase
    .from("vendors")
    .select("board_settings")
    .eq("id", booth.data.vendor_id)
    .maybeSingle();
  return { value: vendor.data?.board_settings, failed: Boolean(vendor.error) };
}

/** What an estimate is worked out from, or null when the orders cannot be read.
 * A failed settings read is only flagged: each page decides what that means. */
export async function readEstimateInputs(
  supabase: ServiceClient,
  boothId: string,
  activeSince: string,
) {
  const [active, recent, settings] = await Promise.all([
    readActive(supabase, boothId, activeSince),
    readRecent(supabase, boothId),
    readBoardSettings(supabase, boothId),
  ]);
  if (!active || !recent) return null;
  return {
    active,
    recent,
    board_settings: settings.value,
    settingsFailed: settings.failed,
  };
}

/** Recent typical prep time times the orders ranked ahead of this one. */
export function toEstimate(inputs: EstimateInputs): WaitEstimate {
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

async function readNewcomerWait(boothId: string): Promise<string | null> {
  const supabase = await createServiceClient();
  const inputs = await readEstimateInputs(
    supabase,
    boothId,
    activeOrdersSince(),
  );
  // Without the vendor's settings there is no telling whether they turned the
  // estimate off.
  if (!inputs || inputs.settingsFailed) return null;
  const { seconds } = toEstimate({ target: NEWCOMER, ...inputs });
  return seconds === null ? null : estimateRangeLabel(seconds);
}

/** The estimate label for someone about to order, or null to show nothing. Only
 * the label leaves the server. */
export function loadMenuWaitLabel(boothId: string): Promise<string | null> {
  return withDeadline(readNewcomerWait(boothId), null, "menu wait estimate");
}
