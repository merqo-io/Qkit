import { z } from "zod";
import {
  BUSINESS_DAY_CUTOFF_HOUR,
  businessDayKey,
  addDays,
  comparison,
  listDaysOut,
  moneyBreakdown,
  monthTotals,
  rush,
  whatSold,
  type Basis,
  type MoneyBreakdown,
  type MoneyRow,
  type InsightOrder,
} from "@/lib/insights/day-summary";
import { hourLabel, monthLabel, shortDayLabel } from "@/lib/insights/format";
import { ordersDrilldownHref } from "@/lib/vendor-orders/drilldown";

const DAY_PARAM = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const SGT = "+08:00";
const HOUR_MS = 3_600_000;
/** A longest wait at or past this many minutes marks the hour as slow. */
export const SLOW_WAIT_MIN = 10;

export type DayEntry = {
  day: string;
  label: string;
  orderCount: number;
  madeCents: number;
  href: string;
};
export type MonthGroup = {
  month: string;
  label: string;
  madeCents: number;
  daysOut: number;
  days: DayEntry[];
};
export type MoneyRowView = {
  key: string;
  label: string;
  note: string;
  count: number;
  cents: number;
  tone: "success" | "claimed" | "muted" | "default";
  href: string;
};
export type SoldView = {
  name: string;
  qty: number;
  cents: number;
  options: string;
  usualQty: number | null;
  /** Only a gap of 5 or more is worth a marker. */
  marker: { direction: "up" | "down"; amount: number } | null;
};
export type RushView = {
  hour: number;
  label: string;
  orders: number;
  waitMin: number | null;
  slow: boolean;
  href: string;
};
export type ComparisonView = {
  deltaCents: number;
  otherDay: string;
  otherLabel: string;
};

export type OverviewModel = {
  day: string;
  dayLabel: string;
  months: MonthGroup[];
  hero: { madeCents: number; orderCount: number };
  comparisons: Record<Basis, ComparisonView | null>;
  claimed: { count: number; href: string } | null;
  money: MoneyRowView[];
  sold: { items: SoldView[]; noSales: string[] };
  rush: { sentence: string; hours: RushView[] };
};

type DrillArgs = Parameters<typeof ordersDrilldownHref>[0];

const BIG_GAP = 5;

function orderCountLabel(n: number): string {
  return `${n} ${n === 1 ? "order" : "orders"}`;
}

/** Exact SGT instant for a business-day key at a wall-clock hour, rolling past midnight when before the cutoff. */
export function businessHourMs(day: string, hour: number): number {
  const date = hour < BUSINESS_DAY_CUTOFF_HOUR ? addDays(day, 1) : day;
  return Date.parse(`${date}T${String(hour).padStart(2, "0")}:00:00${SGT}`);
}

export function dayBoundsMs(day: string): { sinceMs: number; untilMs: number } {
  return {
    sinceMs: businessHourMs(day, BUSINESS_DAY_CUTOFF_HOUR),
    untilMs: businessHourMs(addDays(day, 1), BUSINESS_DAY_CUTOFF_HOUR),
  };
}

/** First instant at or after `ms` that starts a business day, so no fetched day is cut short. */
export function alignToBusinessDay(ms: number): number {
  const day = businessDayKey(new Date(ms).toISOString());
  const start = dayBoundsMs(day).sinceMs;
  return start >= ms ? start : dayBoundsMs(addDays(day, 1)).sinceMs;
}

function monthOf(day: string): string {
  return day.slice(0, 7);
}

export function overviewHref(day: string, boothId?: string): string {
  const qs = new URLSearchParams({ view: "overview", day });
  if (boothId) qs.set("booth", boothId);
  return `/dashboard/insights?${qs.toString()}`;
}

function waitPhrase(min: number): string {
  return `${Math.max(1, Math.round(min))} min`;
}

function rushSentence(busiest: number | null, longest: number | null): string {
  if (busiest === null) return "No orders to show.";
  const base = `Busiest ${hourLabel(busiest)} to ${hourLabel((busiest + 1) % 24)}.`;
  return longest === null
    ? base
    : `${base} Customers waited up to ${waitPhrase(longest)}.`;
}

type OtherPaid = { pointer: MoneyRow; unrecorded: MoneyRow };

/** Confirmed, non-cancelled orders split by exactly the kind their link filters on. */
function otherPaid(orders: InsightOrder[], day: string): OtherPaid {
  const confirmed = orders.filter(
    (o) =>
      businessDayKey(o.created_at) === day &&
      o.status !== "cancelled" &&
      o.payment_status === "confirmed",
  );
  const row = (list: InsightOrder[]): MoneyRow => ({
    count: list.length,
    cents: list.reduce((sum, o) => sum + o.total_cents, 0),
  });
  return {
    pointer: row(confirmed.filter((o) => o.payment_method_kind === "pointer")),
    unrecorded: row(confirmed.filter((o) => !o.payment_method_kind)),
  };
}

function moneyRows(
  mb: MoneyBreakdown,
  other: OtherPaid,
  link: (extra: Partial<DrillArgs>) => string,
): MoneyRowView[] {
  // The payment filter does not exclude cancelled orders, but these counts do.
  const live = (extra: Partial<DrillArgs>) =>
    link({ status: "active", ...extra });
  const rows: (MoneyRowView | null)[] = [
    {
      key: "paynow",
      label: "Paid by PayNow",
      note: orderCountLabel(mb.paidPayNow.count),
      ...mb.paidPayNow,
      tone: "success",
      href: live({ payment: "confirmed", kind: "paynow" }),
    },
    other.pointer.count
      ? {
          key: "pointer",
          label: "Paid another way",
          note: orderCountLabel(other.pointer.count),
          ...other.pointer,
          tone: "default",
          href: live({ payment: "confirmed", kind: "pointer" }),
        }
      : null,
    other.unrecorded.count
      ? {
          key: "unrecorded",
          label: "Paid, method not recorded",
          note: orderCountLabel(other.unrecorded.count),
          ...other.unrecorded,
          tone: "default",
          href: live({ payment: "confirmed", kind: "none" }),
        }
      : null,
    {
      key: "offline",
      label: "Not paid online",
      note: `${orderCountLabel(mb.notPaidOnline.count)}, you collected these`,
      ...mb.notPaidOnline,
      tone: "default",
      href: live({ payment: "not_required" }),
    },
    {
      key: "check",
      label: "To check",
      note: orderCountLabel(mb.toCheck.count),
      count: mb.toCheck.count,
      cents: mb.toCheck.cents,
      tone: "claimed",
      href: live({ payment: "claimed" }),
    },
    mb.pending.count
      ? {
          key: "pending",
          label: "Waiting for payment",
          note: orderCountLabel(mb.pending.count),
          ...mb.pending,
          tone: "default",
          href: live({ payment: "pending" }),
        }
      : null,
    {
      key: "cancelled",
      label: "Cancelled",
      note: `${orderCountLabel(mb.cancelled.count)}, no money taken`,
      ...mb.cancelled,
      tone: "muted",
      href: link({ status: "cancelled" }),
    },
  ];
  return rows.filter((x): x is MoneyRowView => x !== null);
}

export function buildOverview({
  orders,
  day,
  menuItemNames,
  boothId,
}: {
  orders: InsightOrder[];
  day: string;
  menuItemNames: string[];
  boothId?: string;
}): OverviewModel {
  const { sinceMs, untilMs } = dayBoundsMs(day);
  const link = (extra: Partial<DrillArgs>) =>
    ordersDrilldownHref({
      boothId,
      sinceMs,
      untilMs,
      back: "overview",
      ...extra,
    });

  const days = listDaysOut(orders);
  const months: MonthGroup[] = [
    ...new Set(days.map((d) => monthOf(d.day))),
  ].map((month) => ({
    month,
    label: monthLabel(month),
    ...monthTotals(days, month),
    days: days
      .filter((d) => monthOf(d.day) === month)
      .map((d) => ({
        day: d.day,
        label: shortDayLabel(d.day),
        orderCount: d.orderCount,
        madeCents: d.madeCents,
        href: overviewHref(d.day, boothId),
      })),
  }));

  const hero = days.find((d) => d.day === day) ?? {
    madeCents: 0,
    orderCount: 0,
  };

  const cmp = (basis: Basis): ComparisonView | null => {
    const c = comparison(orders, day, basis);
    return c
      ? {
          deltaCents: c.deltaCents,
          otherDay: c.otherDay,
          otherLabel: shortDayLabel(c.otherDay),
        }
      : null;
  };

  const mb = moneyBreakdown(orders, day);
  const claimed = mb.toCheck.count
    ? {
        count: mb.toCheck.count,
        href: link({ status: "active", payment: "claimed" }),
      }
    : null;

  const money = moneyRows(mb, otherPaid(orders, day), link);

  const sold = whatSold(orders, day, menuItemNames);
  const r = rush(orders, day);

  return {
    day,
    dayLabel: shortDayLabel(day),
    months,
    hero: { madeCents: hero.madeCents, orderCount: hero.orderCount },
    comparisons: {
      "last-day-out": cmp("last-day-out"),
      "same-weekday": cmp("same-weekday"),
    },
    claimed,
    money,
    sold: {
      noSales: sold.noSales,
      items: sold.items.map((it) => ({
        name: it.name,
        qty: it.qty,
        cents: it.cents,
        options: it.options.map((o) => `${o.label} ${o.qty}`).join(" · "),
        usualQty: it.usualQty,
        marker:
          it.delta !== null && Math.abs(it.delta) >= BIG_GAP
            ? {
                direction: it.delta > 0 ? "up" : "down",
                amount: Math.round(Math.abs(it.delta)),
              }
            : null,
      })),
    },
    rush: {
      sentence: rushSentence(r.busiestHour, r.longestWaitMin),
      hours: r.hours.map((h) => {
        const start = businessHourMs(day, h.hour);
        return {
          hour: h.hour,
          label: hourLabel(h.hour),
          orders: h.orders,
          waitMin: h.longestWaitMin,
          slow: (h.longestWaitMin ?? 0) >= SLOW_WAIT_MIN,
          href: ordersDrilldownHref({
            boothId,
            sinceMs: start,
            untilMs: start + HOUR_MS,
            back: "overview",
          }),
        };
      }),
    },
  };
}

/** The requested day when it has orders, otherwise the latest business day with orders. */
export function pickDay(
  requested: string | undefined,
  available: string[],
): string | null {
  const parsed = DAY_PARAM.safeParse(requested);
  if (parsed.success && available.includes(parsed.data)) return parsed.data;
  return available[0] ?? null;
}
