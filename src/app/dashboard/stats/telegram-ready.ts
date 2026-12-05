import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types";
import { readAllRows } from "@/lib/supabase/read-all";

export type TelegramReadyRow = {
  sent_at: string;
  delivered_at: string | null;
  first_tapped_at: string | null;
};

export type TelegramReadyWindow = {
  days: 7 | 30;
  sent: number;
  /** Null until any message in the window has a delivery time (older merqo builds never report it). */
  delivered: number | null;
  tapped: number;
  /** Null when nothing was sent, so the card shows "-" instead of 0%. */
  tapRate: number | null;
};

const DAY_MS = 86_400_000;

/** Last 30 days of the vendor's ready-alert rows; RLS scopes them. A read
 *  failure (for example migration 0136 not applied yet) yields no rows rather
 *  than breaking the whole Stats page. */
export async function fetchTelegramReadyRows(
  supabase: SupabaseClient<Database>,
  nowMs: number,
): Promise<TelegramReadyRow[]> {
  try {
    return await readAllRows((from, to) =>
      supabase
        .from("order_ready_notifications")
        .select("sent_at, delivered_at, first_tapped_at")
        .gte("sent_at", new Date(nowMs - 30 * DAY_MS).toISOString())
        .order("order_id")
        .range(from, to),
    );
  } catch (err) {
    console.error("fetchTelegramReadyRows failed", err);
    return [];
  }
}

export function summarizeTelegramReady(
  rows: TelegramReadyRow[],
  nowMs: number,
): TelegramReadyWindow[] {
  return ([7, 30] as const).map((days) => {
    const since = nowMs - days * DAY_MS;
    const inWindow = rows.filter((r) => Date.parse(r.sent_at) >= since);
    const delivered = inWindow.filter((r) => r.delivered_at).length;
    const tapped = inWindow.filter((r) => r.first_tapped_at).length;
    return {
      days,
      sent: inWindow.length,
      delivered: delivered > 0 ? delivered : null,
      tapped,
      tapRate: inWindow.length > 0 ? tapped / inWindow.length : null,
    };
  });
}
