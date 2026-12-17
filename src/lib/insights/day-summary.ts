import { sgtHour } from "@/lib/tz";
import type {
  OrderItem,
  OrderStatus,
  PaymentStatus,
  SelectedOption,
} from "@/lib/types";

export type InsightOrder = {
  id: string;
  order_number?: string | null;
  status: OrderStatus;
  total_cents: number;
  items: OrderItem[];
  created_at: string;
  ready_at?: string | null;
  payment_status: PaymentStatus | null;
  payment_method_kind?: "paynow" | "pointer" | null;
};

export type DayOut = { day: string; madeCents: number; orderCount: number };
export type Basis = "last-day-out" | "same-weekday";

const MS_PER_HOUR = 3_600_000;
const SGT_OFFSET_HOURS = 8;
/** A business day runs to 04:00 SGT, so late-night orders stay with the evening they belong to. */
export const BUSINESS_DAY_CUTOFF_HOUR = 4;
const PRIOR_DAYS_FOR_USUAL = 4;
const MS_PER_MIN = 60_000;

/** Shifting by (offset - cutoff) hours makes the UTC date equal the SGT business date. */
export function businessDayKey(iso: string): string {
  const shifted =
    Date.parse(iso) +
    (SGT_OFFSET_HOURS - BUSINESS_DAY_CUTOFF_HOUR) * MS_PER_HOUR;
  return new Date(shifted).toISOString().slice(0, 10);
}

function isLive(o: InsightOrder): boolean {
  return o.status !== "cancelled";
}

function isMade(o: InsightOrder): boolean {
  return (
    o.payment_status === "confirmed" || o.payment_status === "not_required"
  );
}

function ordersOn(orders: InsightOrder[], day: string): InsightOrder[] {
  return orders.filter((o) => businessDayKey(o.created_at) === day);
}

function liveOn(orders: InsightOrder[], day: string): InsightOrder[] {
  return ordersOn(orders, day).filter(isLive);
}

function sumMade(orders: InsightOrder[]): number {
  return orders
    .filter((o) => isLive(o) && isMade(o))
    .reduce((s, o) => s + o.total_cents, 0);
}

export function daySummary(
  orders: InsightOrder[],
  day: string,
): { madeCents: number; orderCount: number } {
  const live = liveOn(orders, day);
  return { madeCents: sumMade(live), orderCount: live.length };
}

/** Days with at least one non-cancelled order, newest first. */
export function listDaysOut(orders: InsightOrder[]): DayOut[] {
  const keys = new Set(
    orders.filter(isLive).map((o) => businessDayKey(o.created_at)),
  );
  return [...keys]
    .sort()
    .reverse()
    .map((day) => ({ day, ...daySummary(orders, day) }));
}

/** month is "YYYY-MM". */
export function monthTotals(
  days: DayOut[],
  month: string,
): { madeCents: number; daysOut: number } {
  const inMonth = days.filter((d) => d.day.startsWith(month));
  return {
    madeCents: inMonth.reduce((s, d) => s + d.madeCents, 0),
    daysOut: inMonth.length,
  };
}

export function addDays(day: string, delta: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function comparison(
  orders: InsightOrder[],
  day: string,
  basis: Basis,
): { otherDay: string; deltaCents: number } | null {
  let otherDay: string | undefined;
  if (basis === "same-weekday") {
    otherDay = addDays(day, -7);
    if (liveOn(orders, otherDay).length === 0) return null;
  } else {
    otherDay = listDaysOut(orders).find((d) => d.day < day)?.day;
    if (!otherDay) return null;
  }
  return {
    otherDay,
    deltaCents:
      daySummary(orders, day).madeCents -
      daySummary(orders, otherDay).madeCents,
  };
}

export type MoneyRow = { count: number; cents: number };
export type ToCheckOrder = {
  id: string;
  displayNumber: string | null;
  totalCents: number;
  createdAt: string;
};
export type MoneyBreakdown = {
  paidPayNow: MoneyRow;
  paidOther: MoneyRow;
  notPaidOnline: MoneyRow;
  toCheck: MoneyRow & { orders: ToCheckOrder[] };
  pending: MoneyRow;
  cancelled: MoneyRow;
};

function row(orders: InsightOrder[]): MoneyRow {
  return {
    count: orders.length,
    cents: orders.reduce((s, o) => s + o.total_cents, 0),
  };
}

export function moneyBreakdown(
  orders: InsightOrder[],
  day: string,
): MoneyBreakdown {
  const all = ordersOn(orders, day);
  const live = all.filter(isLive);
  const confirmed = live.filter((o) => o.payment_status === "confirmed");
  const claimed = live.filter((o) => o.payment_status === "claimed");
  return {
    paidPayNow: row(
      confirmed.filter((o) => o.payment_method_kind === "paynow"),
    ),
    paidOther: row(confirmed.filter((o) => o.payment_method_kind !== "paynow")),
    notPaidOnline: row(live.filter((o) => o.payment_status === "not_required")),
    toCheck: {
      ...row(claimed),
      orders: claimed.map((o) => ({
        id: o.id,
        displayNumber: o.order_number ?? null,
        totalCents: o.total_cents,
        createdAt: o.created_at,
      })),
    },
    pending: row(live.filter((o) => o.payment_status === "pending")),
    cancelled: { count: all.length - live.length, cents: 0 },
  };
}

export type SoldItem = {
  name: string;
  qty: number;
  cents: number;
  options: { label: string; qty: number }[];
  usualQty: number | null;
  delta: number | null;
};

function optionLabel(o: SelectedOption): string {
  return o.choice;
}

function itemCents(it: OrderItem): number {
  return (it.price_cents ?? 0) * it.quantity;
}

function qtyByName(orders: InsightOrder[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of orders)
    for (const it of o.items)
      m.set(it.name, (m.get(it.name) ?? 0) + it.quantity);
  return m;
}

export function whatSold(
  orders: InsightOrder[],
  day: string,
  menuItemNames: string[] = [],
): { items: SoldItem[]; noSales: string[] } {
  const live = liveOn(orders, day);
  const priorDays = listDaysOut(orders)
    .filter((d) => d.day < day)
    .slice(0, PRIOR_DAYS_FOR_USUAL)
    .map((d) => qtyByName(liveOn(orders, d.day)));

  const acc = new Map<
    string,
    { qty: number; cents: number; options: Map<string, number> }
  >();
  for (const o of live) {
    for (const it of o.items) {
      const e = acc.get(it.name) ?? { qty: 0, cents: 0, options: new Map() };
      e.qty += it.quantity;
      e.cents += itemCents(it);
      for (const opt of it.options ?? []) {
        const label = optionLabel(opt);
        e.options.set(label, (e.options.get(label) ?? 0) + it.quantity);
      }
      acc.set(it.name, e);
    }
  }

  const items = [...acc.entries()]
    .map(([name, e]): SoldItem => {
      const usualQty = priorDays.length
        ? priorDays.reduce((s, m) => s + (m.get(name) ?? 0), 0) /
          priorDays.length
        : null;
      return {
        name,
        qty: e.qty,
        cents: e.cents,
        options: [...e.options.entries()]
          .map(([label, qty]) => ({ label, qty }))
          .sort((a, b) => b.qty - a.qty || a.label.localeCompare(b.label)),
        usualQty,
        delta: usualQty === null ? null : e.qty - usualQty,
      };
    })
    .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));

  return {
    items,
    noSales: menuItemNames.filter((n) => !acc.has(n)),
  };
}

export type RushHour = {
  hour: number;
  orders: number;
  longestWaitMin: number | null;
};

/** Hours before the cutoff sort after the evening they belong to. */
function dayHourIndex(hour: number): number {
  return hour < BUSINESS_DAY_CUTOFF_HOUR ? hour + 24 : hour;
}

function waitMin(o: InsightOrder): number | null {
  if (!o.ready_at) return null;
  const ms = Date.parse(o.ready_at) - Date.parse(o.created_at);
  return Number.isNaN(ms) || ms < 0 ? null : ms / MS_PER_MIN;
}

export function rush(
  orders: InsightOrder[],
  day: string,
): {
  hours: RushHour[];
  busiestHour: number | null;
  longestWaitMin: number | null;
} {
  const live = liveOn(orders, day);
  if (live.length === 0)
    return { hours: [], busiestHour: null, longestWaitMin: null };

  const byIdx = new Map<number, { orders: number; wait: number | null }>();
  for (const o of live) {
    const idx = dayHourIndex(sgtHour(o.created_at));
    const e = byIdx.get(idx) ?? { orders: 0, wait: null };
    e.orders += 1;
    const w = waitMin(o);
    if (w !== null) e.wait = Math.max(e.wait ?? 0, w);
    byIdx.set(idx, e);
  }

  const idxs = [...byIdx.keys()];
  const first = Math.min(...idxs);
  const last = Math.max(...idxs);
  const hours: RushHour[] = [];
  for (let i = first; i <= last; i++) {
    const e = byIdx.get(i);
    hours.push({
      hour: i % 24,
      orders: e?.orders ?? 0,
      longestWaitMin: e?.wait ?? null,
    });
  }

  const busiest = hours.reduce(
    (a, b) => (b.orders > a.orders ? b : a),
    hours[0],
  );
  const waits = hours.flatMap((h) =>
    h.longestWaitMin === null ? [] : [h.longestWaitMin],
  );
  return {
    hours,
    busiestHour: busiest.hour,
    longestWaitMin: waits.length ? Math.max(...waits) : null,
  };
}
