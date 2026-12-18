import { z } from "zod";
import type { createServerClient } from "@/lib/supabase/server";
import type { Database, OrderItem, PrintStatus } from "@/lib/types";

type Supabase = Awaited<ReturnType<typeof createServerClient>>;

export const orderIdSchema = z.string().uuid();

// Explicit list so access_token (the customer's status-page secret) and
// idempotency_key never leave the database for this page.
export const ORDER_DETAIL_COLUMNS =
  "id, booth_id, order_number, customer_name, items, status, total_cents, discount_code, discount_label, discount_cents, payment_status, payment_method_kind, paid_at, print_status, print_status_updated_at, created_at, ready_at, completed_at, source, cancel_reason, pay_code" as const;

type OrdersRow = Database["qkit"]["Tables"]["orders"]["Row"];

export type OrderDetailRow = Pick<
  OrdersRow,
  | "id"
  | "booth_id"
  | "order_number"
  | "customer_name"
  | "items"
  | "status"
  | "total_cents"
  | "discount_code"
  | "discount_label"
  | "discount_cents"
  | "payment_status"
  | "payment_method_kind"
  | "paid_at"
  | "print_status"
  | "print_status_updated_at"
  | "created_at"
  | "ready_at"
  | "completed_at"
  | "source"
  | "cancel_reason"
  | "pay_code"
>;

export type StatusEvent = {
  from_status: string | null;
  to_status: string;
  created_at: string;
};

export type TimelineStep = {
  key: string;
  status: string;
  at: string;
};

export type OrderDetail = {
  order: OrderDetailRow;
  boothName: string;
  items: OrderItem[];
  timeline: TimelineStep[];
  eventsFailed: boolean;
};

export type OrderDetailResult =
  | { kind: "ok"; detail: OrderDetail }
  | { kind: "not_found" }
  | { kind: "error" };

const optionSchema = z.object({ group: z.string(), choice: z.string() });
const itemSchema = z.object({
  menuItemId: z.string().catch(""),
  name: z.string(),
  price_cents: z.number().optional(),
  quantity: z.number().catch(1),
  options: z.array(optionSchema).optional(),
});

/** Drops malformed lines rather than failing the page: the JSONB is historical and old shapes exist. */
export function parseOrderItems(raw: unknown): OrderItem[] {
  if (!Array.isArray(raw)) return [];
  const items: OrderItem[] = [];
  for (const line of raw) {
    const parsed = itemSchema.safeParse(line);
    if (parsed.success) items.push(parsed.data);
  }
  return items;
}

/** Line total in cents; undefined when the line carries no price snapshot. */
export function lineTotalCents(item: OrderItem): number | undefined {
  return item.price_cents === undefined
    ? undefined
    : item.price_cents * item.quantity;
}

/**
 * Chronological steps. Orders whose first event is later than creation (or
 * that have no events at all) get a synthetic "placed" step so the timeline
 * always starts at the moment the order was created.
 */
export function buildTimeline(
  createdAt: string,
  events: StatusEvent[],
): TimelineStep[] {
  const sorted = [...events].sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
  );
  const steps: TimelineStep[] = sorted.map((e, i) => ({
    key: `${i}-${e.to_status}-${e.created_at}`,
    status: e.to_status,
    at: e.created_at,
  }));
  const first = sorted[0];
  if (!first || Date.parse(first.created_at) > Date.parse(createdAt)) {
    steps.unshift({ key: "placed", status: "placed", at: createdAt });
  }
  return steps;
}

const SGT_DATE_TIME = new Intl.DateTimeFormat("en-SG", {
  timeZone: "Asia/Singapore",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  hour12: true,
});

/** SGT date and time with seconds, in a fixed zone so server and client agree. */
export function sgtDateTime(iso: string): string {
  return SGT_DATE_TIME.format(new Date(iso));
}

/**
 * Compact gap between two instants for the timeline ("45s", "4m 20s", "1h 5m").
 * Returns null when the clock order is inverted so a skewed row never shows a
 * negative wait.
 */
export function formatElapsed(fromIso: string, toIso: string): string | null {
  const seconds = Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const rest = seconds % 60;
    return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  return restMinutes ? `${hours}h ${restMinutes}m` : `${hours}h`;
}

export function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** True when qkit's mirror says anything was ever queued for printing. */
export function hasPrintActivity(status: PrintStatus): boolean {
  return status !== "not_required";
}

/**
 * Link to printkit's vendor job history. Null when the base URL is unset or
 * malformed so the page hides the section instead of guessing a host.
 */
export function printkitHistoryUrl(base: string | undefined): string | null {
  if (!base) return null;
  try {
    return new URL("/dashboard/history", base).toString();
  } catch {
    return null;
  }
}

/** Orders older than the plan's history window are treated as not found. */
export function withinHistoryWindow(
  createdAt: string,
  windowStartIso: string | null,
): boolean {
  return (
    windowStartIso === null ||
    Date.parse(createdAt) >= Date.parse(windowStartIso)
  );
}

/**
 * Reads one order, its booth name and status events through the user-session
 * client only; RLS hides other vendors' orders, which surface as not_found.
 */
export async function fetchOrderDetail(
  supabase: Supabase,
  orderId: string,
  windowStartIso: string | null,
): Promise<OrderDetailResult> {
  const { data, error } = await supabase
    .from("orders")
    .select(ORDER_DETAIL_COLUMNS)
    .eq("id", orderId)
    .maybeSingle();
  if (error) {
    console.error("order detail read failed", error.message);
    return { kind: "error" };
  }
  if (!data) return { kind: "not_found" };
  const order: OrderDetailRow = data;
  if (!withinHistoryWindow(order.created_at, windowStartIso)) {
    return { kind: "not_found" };
  }

  const [booth, events] = await Promise.all([
    supabase
      .from("booths")
      .select("name")
      .eq("id", order.booth_id)
      .maybeSingle(),
    supabase
      .from("order_status_events")
      .select("from_status, to_status, created_at")
      .eq("order_id", orderId)
      .order("created_at", { ascending: true }),
  ]);
  if (events.error) {
    console.error("order events read failed", events.error.message);
  }

  return {
    kind: "ok",
    detail: {
      order,
      boothName: booth.data?.name ?? "Booth",
      items: parseOrderItems(order.items),
      timeline: buildTimeline(order.created_at, events.data ?? []),
      eventsFailed: Boolean(events.error),
    },
  };
}
