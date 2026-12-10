import { z } from "zod";
import { sgtStartOfDayIso } from "@/lib/tz";
import type { OrderSource, OrderStatus, PaymentStatus } from "@/lib/types";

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
export const HISTORY_SOURCES: OrderSource[] = ["qr", "walkup"];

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
    "pending",
    "confirmed",
    "preparing",
    "ready",
    "completed",
    "cancelled",
  ]),
  payment: optionalEnum(["not_required", "pending", "claimed", "confirmed"]),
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
  status?: OrderStatus;
  payment?: PaymentStatus;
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
  if (filters.fromDate || filters.toDate) {
    const fromMs = filters.fromDate ? sgtDayStartMs(filters.fromDate) : null;
    const toMs = filters.toDate ? sgtDayStartMs(filters.toDate) : null;
    return {
      fromIso: fromMs === null ? null : new Date(fromMs).toISOString(),
      toExclusiveIso:
        toMs === null ? null : new Date(toMs + DAY_MS).toISOString(),
    };
  }
  const todayMs = Date.parse(sgtStartOfDayIso(now));
  const daysBack = { today: 0, "7d": 6, "30d": 29, all: null }[filters.range];
  return {
    fromIso:
      daysBack === null
        ? null
        : new Date(todayMs - daysBack * DAY_MS).toISOString(),
    toExclusiveIso: null,
  };
}

/** Query string for a filter set, omitting defaults so URLs stay short. */
export function historySearchParams(
  filters: HistoryFilters,
  overrides: Partial<HistoryFilters> = {},
): URLSearchParams {
  const f = { ...filters, ...overrides };
  const params = new URLSearchParams();
  if (f.boothId) params.set("booth", f.boothId);
  if (f.fromDate || f.toDate) {
    if (f.fromDate) params.set("from", f.fromDate);
    if (f.toDate) params.set("to", f.toDate);
  } else if (f.range !== "today") {
    params.set("range", f.range);
  }
  if (f.status) params.set("status", f.status);
  if (f.payment) params.set("payment", f.payment);
  if (f.source) params.set("source", f.source);
  if (f.q) params.set("q", f.q);
  if (f.page > 1) params.set("page", String(f.page));
  return params;
}
