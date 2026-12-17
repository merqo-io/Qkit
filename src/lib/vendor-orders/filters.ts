import { z } from "zod";
import { businessDayKey } from "@/lib/insights/day-summary";
import type {
  OrderSource,
  OrderStatus,
  PaymentKind,
  PaymentStatus,
} from "@/lib/types";

export const HISTORY_PAGE_SIZE = 25;
export const SEARCH_MAX_LENGTH = 60;

export const HISTORY_RANGES = ["today", "7d", "30d", "all"] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];

export const HISTORY_STATUSES: OrderStatus[] = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "completed",
  "cancelled",
];
export const HISTORY_PAYMENT_STATUSES: PaymentStatus[] = [
  "not_required",
  "pending",
  "claimed",
  "confirmed",
];
/** `none` is an order with no online payment method (payment_method_kind IS NULL). */
export const HISTORY_KINDS = ["paynow", "pointer", "none"] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];
export const HISTORY_SOURCES: OrderSource[] = ["qr", "walkup"];

/** Every status except cancelled: the orders the stats Orders tile counts. */
export type HistoryStatusFilter = OrderStatus | "active";
/** Payment that counts as revenue: collected, or no payment needed. */
export type HistoryPaymentFilter = PaymentStatus | "paid";

export const PAID_PAYMENT_STATUSES: PaymentStatus[] = [
  "confirmed",
  "not_required",
];

const DAY_MS = 24 * 60 * 60 * 1000;
const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function sgtDayStartMs(date: string): number | null {
  if (!DATE_PATTERN.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00+08:00`);
  if (Number.isNaN(ms)) return null;
  const roundTrip = new Date(ms + SGT_OFFSET_MS).toISOString().slice(0, 10);
  return roundTrip === date ? ms : null;
}

// An unknown value (including the form's "all" option) means "no filter"
// rather than an error, so a stale or hand-edited URL still renders.
function optionalEnum<T extends string>(values: readonly [T, ...T[]]) {
  return z.enum(values).optional().catch(undefined);
}

const rawParamsSchema = z.object({
  booth: z.uuid().optional().catch(undefined),
  range: z.enum(HISTORY_RANGES).catch("today"),
  from: z.string().optional().catch(undefined),
  to: z.string().optional().catch(undefined),
  status: optionalEnum([
    "active",
    "pending",
    "confirmed",
    "preparing",
    "ready",
    "completed",
    "cancelled",
  ]),
  payment: optionalEnum([
    "paid",
    "not_required",
    "pending",
    "claimed",
    "confirmed",
  ]),
  since: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)))
    .optional()
    .catch(undefined),
  until: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)))
    .optional()
    .catch(undefined),
  kind: optionalEnum(HISTORY_KINDS),
  back: optionalEnum(["overview"]),
  day: z.string().regex(DATE_PATTERN).optional().catch(undefined),
  source: optionalEnum(["qr", "walkup"]),
  q: z
    .string()
    .transform((v) =>
      v.trim().replace(/^#/, "").trim().slice(0, SEARCH_MAX_LENGTH),
    )
    .optional()
    .catch(undefined),
  page: z.coerce.number().int().min(1).max(100000).catch(1),
});

export type HistoryFilters = {
  boothId?: string;
  range: HistoryRange;
  fromDate?: string;
  toDate?: string;
  /** Exact lower bound on created_at (ISO); wins over fromDate and range. */
  sinceIso?: string;
  /** Exact exclusive upper bound on created_at (ISO); wins over toDate. */
  untilIso?: string;
  /** Online payment method of the order; `none` means no method recorded. */
  kind?: HistoryKind;
  /** Set when the list was opened from the Overview, so it can link back. */
  back?: "overview";
  /** Business day (YYYY-MM-DD) the Overview was showing, kept for the way back. */
  day?: string;
  status?: HistoryStatusFilter;
  payment?: HistoryPaymentFilter;
  source?: OrderSource;
  q?: string;
  page: number;
};

export type HistoryWindow = {
  fromIso: string | null;
  toExclusiveIso: string | null;
};

export type RawSearchParams = Record<string, string | string[] | undefined>;

function firstValue(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export function parseHistoryFilters(raw: RawSearchParams): HistoryFilters {
  const flat: Record<string, string | undefined> = {};
  for (const key of Object.keys(rawParamsSchema.shape)) {
    flat[key] = firstValue(raw[key]);
  }
  const parsed = rawParamsSchema.parse(flat);
  let fromDate =
    parsed.from && sgtDayStartMs(parsed.from) !== null
      ? parsed.from
      : undefined;
  let toDate =
    parsed.to && sgtDayStartMs(parsed.to) !== null ? parsed.to : undefined;
  if (fromDate && toDate && fromDate > toDate) {
    [fromDate, toDate] = [toDate, fromDate];
  }
  return {
    boothId: parsed.booth,
    range: parsed.range,
    fromDate,
    toDate,
    sinceIso: parsed.since ? new Date(parsed.since).toISOString() : undefined,
    untilIso: parsed.until ? new Date(parsed.until).toISOString() : undefined,
    kind: parsed.kind,
    back: parsed.back,
    day:
      parsed.day && sgtDayStartMs(parsed.day) !== null ? parsed.day : undefined,
    status: parsed.status,
    payment: parsed.payment,
    source: parsed.source,
    q: parsed.q ? parsed.q : undefined,
    page: parsed.page,
  };
}

/**
 * The created_at interval a filter set covers, in SGT days. Explicit from/to
 * dates win over the range preset; `toExclusiveIso` is the start of the day
 * after `to` so the whole last day is included.
 */
export function historyWindow(
  filters: HistoryFilters,
  now: Date = new Date(),
): HistoryWindow {
  if (
    filters.sinceIso ||
    filters.untilIso ||
    filters.fromDate ||
    filters.toDate
  ) {
    const fromMs = filters.fromDate ? sgtDayStartMs(filters.fromDate) : null;
    const toMs = filters.toDate ? sgtDayStartMs(filters.toDate) : null;
    const fromIso = fromMs === null ? null : new Date(fromMs).toISOString();
    return {
      fromIso: filters.sinceIso ?? fromIso,
      toExclusiveIso:
        filters.untilIso ??
        (toMs === null ? null : new Date(toMs + DAY_MS).toISOString()),
    };
  }
  // Presets count business days (to 04:00 SGT), the same days the list groups
  // by, so "Today" never splits an evening shift in two.
  const todayMs = Date.parse(
    `${businessDayKey(now.toISOString())}T04:00:00+08:00`,
  );
  const daysBack = { today: 0, "7d": 6, "30d": 29, all: null }[filters.range];
  return {
    fromIso:
      daysBack === null
        ? null
        : new Date(todayMs - daysBack * DAY_MS).toISOString(),
    toExclusiveIso: null,
  };
}

export function historyStatusMatches(
  filter: HistoryStatusFilter | undefined,
  status: OrderStatus,
): boolean {
  if (!filter) return true;
  return filter === "active" ? status !== "cancelled" : status === filter;
}

export function historyKindMatches(
  filter: HistoryKind | undefined,
  kind: PaymentKind | null,
): boolean {
  if (!filter) return true;
  return filter === "none" ? kind === null : kind === filter;
}

export function historyPaymentMatches(
  filter: HistoryPaymentFilter | undefined,
  payment: PaymentStatus,
): boolean {
  if (!filter) return true;
  return filter === "paid"
    ? PAID_PAYMENT_STATUSES.includes(payment)
    : payment === filter;
}

/**
 * The status, payment and created_at conditions of the history query as a
 * pure predicate, so the stats tiles' drill-down links can be checked against
 * the stats numbers without a database.
 */
export function matchesHistoryFilters(
  order: {
    status: OrderStatus;
    payment_status: PaymentStatus;
    payment_method_kind?: PaymentKind | null;
    created_at: string;
  },
  filters: HistoryFilters,
  window: HistoryWindow,
): boolean {
  const created = Date.parse(order.created_at);
  if (window.fromIso !== null && created < Date.parse(window.fromIso))
    return false;
  if (
    window.toExclusiveIso !== null &&
    created >= Date.parse(window.toExclusiveIso)
  )
    return false;
  return (
    historyStatusMatches(filters.status, order.status) &&
    historyPaymentMatches(filters.payment, order.payment_status) &&
    historyKindMatches(filters.kind, order.payment_method_kind ?? null)
  );
}

const PLAIN_PARAMS = [
  ["boothId", "booth"],
  ["sinceIso", "since"],
  ["untilIso", "until"],
  ["status", "status"],
  ["payment", "payment"],
  ["kind", "kind"],
  ["source", "source"],
  ["back", "back"],
  ["day", "day"],
  ["q", "q"],
] as const satisfies readonly (readonly [keyof HistoryFilters, string])[];

/** Query string for a filter set, omitting defaults so URLs stay short. */
export function historySearchParams(
  filters: HistoryFilters,
  overrides: Partial<HistoryFilters> = {},
): URLSearchParams {
  const f = { ...filters, ...overrides };
  const params = new URLSearchParams();
  if (f.fromDate || f.toDate) {
    if (f.fromDate) params.set("from", f.fromDate);
    if (f.toDate) params.set("to", f.toDate);
  } else if (f.range !== "today") {
    params.set("range", f.range);
  }
  for (const [field, key] of PLAIN_PARAMS) {
    const value = f[field];
    if (value) params.set(key, value);
  }
  if (f.page > 1) params.set("page", String(f.page));
  return params;
}

/** Overview URL a drill-down came from, keeping the booth and business day. */
export function overviewBackHref(filters: HistoryFilters): string {
  const params = new URLSearchParams({ view: "overview" });
  if (filters.boothId) params.set("booth", filters.boothId);
  if (filters.day) params.set("day", filters.day);
  return `/dashboard/insights?${params.toString()}`;
}

export const STATEMENT_CHIPS = [
  { id: "all", label: "All" },
  { id: "paynow", label: "PayNow" },
  { id: "counter", label: "Not paid online" },
  { id: "check", label: "To check" },
  { id: "cancel", label: "Cancelled" },
] as const;
export type StatementChip = (typeof STATEMENT_CHIPS)[number]["id"];

/** The chip a filter set reads as; a drill-down with extra filters still lights the closest one. */
export function chipOf(filters: HistoryFilters): StatementChip {
  if (filters.status === "cancelled") return "cancel";
  if (filters.payment === "claimed") return "check";
  if (filters.kind === "paynow") return "paynow";
  if (filters.kind === "none") return "counter";
  return "all";
}

/** Filter changes a chip makes: it replaces status, payment and kind, and returns to page 1. */
export function chipOverrides(chip: StatementChip): Partial<HistoryFilters> {
  const cleared: Partial<HistoryFilters> = {
    status: undefined,
    payment: undefined,
    kind: undefined,
    page: 1,
  };
  switch (chip) {
    case "paynow":
      return { ...cleared, kind: "paynow" };
    case "counter":
      return { ...cleared, kind: "none" };
    case "check":
      return { ...cleared, status: "active", payment: "claimed" };
    case "cancel":
      return { ...cleared, status: "cancelled" };
    default:
      return cleared;
  }
}

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
/** Business days start at 04:00 SGT, so a day link spans 24h from that instant. */
const BUSINESS_DAY_OFFSET_MS = 4 * MS_PER_HOUR;

const LABEL_DAY = new Intl.DateTimeFormat("en-SG", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "short",
});

const dayText = (d: Date) => LABEL_DAY.format(d).replace(",", "");

const LABEL_HOUR = new Intl.DateTimeFormat("en-SG", {
  timeZone: "UTC",
  hour: "numeric",
  hour12: true,
});

/**
 * The range control's text for a filter set. An Overview drill-down carries an
 * exact since/until instant, so it reads as the day or hour that was clicked
 * rather than "Custom dates". Returns null for the plain presets.
 */
export function drilldownRangeLabel(filters: HistoryFilters): string | null {
  const { sinceIso, untilIso } = filters;
  if (sinceIso && untilIso) {
    const sinceMs = Date.parse(sinceIso);
    const spanMs = Date.parse(untilIso) - sinceMs;
    if (spanMs > 0 && spanMs <= MS_PER_HOUR) {
      const sgt = new Date(sinceMs + SGT_OFFSET_MS);
      return `${dayText(sgt)}, ${LABEL_HOUR.format(sgt).toLowerCase()}`;
    }
    const onBoundary =
      (((sinceMs + SGT_OFFSET_MS) % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY ===
      BUSINESS_DAY_OFFSET_MS;
    if (
      onBoundary &&
      spanMs >= 23 * MS_PER_HOUR &&
      spanMs <= 25 * MS_PER_HOUR
    ) {
      const day = new Date(sinceMs + SGT_OFFSET_MS - BUSINESS_DAY_OFFSET_MS);
      return dayText(day);
    }
  }
  return null;
}
