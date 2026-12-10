import { z } from "zod";
import { PRINT_STUCK_MS } from "@/lib/ticket";
import { uuidSchema } from "@/lib/schemas";
import type { Json } from "@/lib/types";

export const ORDER_PAGE_SIZE = 25;

/** Booth-name matches beyond this are dropped from the order search. */
export const BOOTH_SEARCH_CAP = 100;

const SGT_OFFSET = "+08:00";
const MS_PER_DAY = 86_400_000;

const dayParam = z.iso.date().optional().catch(undefined);

const orderSearchSchema = z.object({
  q: z.string().trim().max(64).catch(""),
  booth: z.string().trim().max(64).catch(""),
  from: dayParam,
  to: dayParam,
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export type OrderSearchParams = z.infer<typeof orderSearchSchema>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Validates the raw /admin/orders searchParams; bad values fall back to "no filter". */
export function parseOrderSearch(
  raw: Record<string, string | string[] | undefined>,
): OrderSearchParams {
  return orderSearchSchema.parse({
    q: first(raw.q) ?? "",
    booth: first(raw.booth) ?? "",
    from: first(raw.from),
    to: first(raw.to),
    page: first(raw.page) ?? 1,
  });
}

export type OrderSearchPlan = {
  idEq: string | null;
  orderNumbers: string[];
  boothId: string | null;
  boothNameLike: string | null;
  createdFrom: string | null;
  createdBefore: string | null;
  rangeFrom: number;
  rangeTo: number;
};

/** Escapes LIKE wildcards; the value only reaches `.ilike()` as a bound parameter. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`).trim();
}

/**
 * Turns validated search params into query pieces. A uuid in `q` is an order
 * id, digits are an order number (stored zero-padded to 4), and the date range
 * is read as Singapore days to match how the vendor board buckets orders.
 */
export function buildOrderSearchPlan(p: OrderSearchParams): OrderSearchPlan {
  const q = p.q;
  const isUuid = uuidSchema.safeParse(q).success;
  const isDigits = /^\d{1,6}$/.test(q);
  const boothIsUuid = uuidSchema.safeParse(p.booth).success;
  const to = p.to
    ? new Date(Date.parse(`${p.to}T00:00:00${SGT_OFFSET}`) + MS_PER_DAY)
    : null;
  const boothLike = p.booth && !boothIsUuid ? escapeLike(p.booth) : "";
  return {
    idEq: isUuid ? q.toLowerCase() : null,
    orderNumbers: isDigits ? [...new Set([q, q.padStart(4, "0")])] : [],
    boothId: boothIsUuid ? p.booth.toLowerCase() : null,
    boothNameLike: boothLike || null,
    createdFrom: p.from
      ? new Date(Date.parse(`${p.from}T00:00:00${SGT_OFFSET}`)).toISOString()
      : null,
    createdBefore: to ? to.toISOString() : null,
    rangeFrom: (p.page - 1) * ORDER_PAGE_SIZE,
    rangeTo: (p.page - 1) * ORDER_PAGE_SIZE + ORDER_PAGE_SIZE,
  };
}

/** True when `q` is non-empty but is neither an order id nor an order number. */
export function isUnsearchableQuery(p: OrderSearchParams): boolean {
  const plan = buildOrderSearchPlan(p);
  return p.q !== "" && plan.idEq === null && plan.orderNumbers.length === 0;
}

/** First initial plus stars, so an admin can tell orders apart without reading a name. */
export function maskCustomerName(name: string): string {
  const t = name.trim();
  if (!t) return "-";
  return `${[...t][0]}***`;
}

/** Host plus the last 4 characters of a push endpoint; the path is a bearer secret. */
export function maskEndpoint(endpoint: string): string {
  try {
    const host = new URL(endpoint).host;
    return `${host}/...${endpoint.slice(-4)}`;
  } catch {
    return "invalid endpoint";
  }
}

export type TimelineEvent = {
  id: string;
  from_status: string | null;
  to_status: string;
  actor: string | null;
  created_at: string;
};

export type TimelineEntry = {
  id: string;
  at: string;
  label: string;
  actorLabel: string;
  isSystem: boolean;
  gapMs: number | null;
};

/**
 * Oldest-first status history. Null actors and any non-uuid actor value
 * (auto-clear, the stale-order sweep) are system actors; a uuid is a person.
 */
export function buildTimeline(events: TimelineEvent[]): TimelineEntry[] {
  const sorted = [...events].sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
  );
  return sorted.map((e, i) => {
    const isPerson = e.actor !== null && uuidSchema.safeParse(e.actor).success;
    const prev = i > 0 ? Date.parse(sorted[i - 1].created_at) : null;
    return {
      id: e.id,
      at: e.created_at,
      label: e.from_status
        ? `${e.from_status} to ${e.to_status}`
        : `created as ${e.to_status}`,
      actorLabel: isPerson ? "vendor" : (e.actor ?? "system"),
      isSystem: !isPerson,
      gapMs: prev === null ? null : Date.parse(e.created_at) - prev,
    };
  });
}

export type PrintState = {
  status: string;
  since: string | null;
  stuck: boolean;
};

/** Same 2 minute queued rule as the vendor board's "Label not printed yet" warning. */
export function printState(
  status: string,
  updatedAt: string | null,
  nowMs: number,
): PrintState {
  const stuck =
    status === "queued" &&
    updatedAt !== null &&
    nowMs - Date.parse(updatedAt) > PRINT_STUCK_MS;
  return { status, since: updatedAt, stuck };
}

/** Printkit has no admin page, so the closest troubleshooting view is the vendor history page. */
export function printkitHistoryUrl(base: string | undefined): string | null {
  if (!base) return null;
  try {
    return new URL("/dashboard/history", base).toString();
  } catch {
    return null;
  }
}

export type ItemLine = {
  quantity: number;
  name: string;
  options: string;
  lineCents: number | null;
};

const itemSchema = z.object({
  name: z.string().catch("Unknown item"),
  quantity: z.number().catch(1),
  price_cents: z.number().optional().catch(undefined),
  options: z
    .array(z.object({ group: z.string(), choice: z.string() }))
    .optional()
    .catch(undefined),
});

/** Flattens the orders.items JSONB into display lines; malformed JSON gives no lines. */
export function summarizeItems(items: Json): ItemLine[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((raw) => {
    const parsed = itemSchema.safeParse(raw);
    if (!parsed.success) return [];
    const it = parsed.data;
    return [
      {
        quantity: it.quantity,
        name: it.name,
        options: (it.options ?? []).map((o) => o.choice).join(", "),
        lineCents:
          it.price_cents === undefined ? null : it.price_cents * it.quantity,
      },
    ];
  });
}

export type ReadyNotification = {
  sent_at: string;
  delivered_at: string | null;
  first_tapped_at: string | null;
  tap_count: number;
};

export type AlertSummary = {
  telegram: {
    state: "not_sent" | "sent" | "delivered" | "tapped";
    sentAt: string | null;
    tapCount: number;
  };
  pushSubscriptions: { masked: string; tag: string; createdAt: string }[];
};

/** Alert delivery for one order with every endpoint masked. */
export function summarizeAlerts(
  notification: ReadyNotification | null,
  subs: { endpoint: string; tag: string; created_at: string }[],
): AlertSummary {
  let state: AlertSummary["telegram"]["state"] = "not_sent";
  if (notification) {
    if (notification.first_tapped_at) state = "tapped";
    else if (notification.delivered_at) state = "delivered";
    else state = "sent";
  }
  return {
    telegram: {
      state,
      sentAt: notification?.sent_at ?? null,
      tapCount: notification?.tap_count ?? 0,
    },
    pushSubscriptions: subs.map((s) => ({
      masked: maskEndpoint(s.endpoint),
      tag: s.tag,
      createdAt: s.created_at,
    })),
  };
}

const stampFormat = new Intl.DateTimeFormat("en-SG", {
  timeZone: "Asia/Singapore",
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/** Compact Singapore-time stamp, the zone vendors and the board work in. */
export function formatStamp(iso: string | null): string {
  if (!iso) return "-";
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "-" : `${stampFormat.format(t)} SGT`;
}

/** Booth payment marker kind from booths.payment JSONB, or null when unset. */
export function boothPaymentKind(payment: Json | null): string | null {
  if (payment && typeof payment === "object" && !Array.isArray(payment)) {
    const kind = payment.kind;
    return typeof kind === "string" ? kind : null;
  }
  return null;
}
