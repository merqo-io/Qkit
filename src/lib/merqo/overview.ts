import { servableBoothIds } from "@/lib/booth/access";
import { isBoothOpen } from "@/lib/hours";
import type { VMOrder } from "@/lib/merqo/vendor-metrics";
import type { Entitlement } from "@/lib/plan";
import { parseBoothHours, parseMenuItems } from "@/lib/schemas";
import { isRevenueOrder } from "@/lib/stats";
import { readAllRows } from "@/lib/supabase/read-all";
import type { createServiceClient } from "@/lib/supabase/server";
import { sgtStartOfDayIso, sgtYesterdayStartIso } from "@/lib/tz";
import { REAL_ORDER_FILTER } from "@/lib/vendor-orders/real-orders";

const DAY_MS = 86_400_000;

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

export type DayTotal = { cents: number; count: number };

export type OverviewBooth = {
  id: string;
  is_active: boolean;
  created_at: string;
  hours: unknown;
  menu_items: unknown;
};

export type Overview = {
  sales: { today: DayTotal; yesterday: DayTotal; week: DayTotal | null };
  has_sales: boolean;
  setup: { has_booth: boolean; has_menu: boolean; booth_open: boolean };
};

export type OverviewInput = {
  plan: Entitlement;
  now: Date;
  /** This vendor's real, non-test orders, reaching back to `overviewWindow().sinceMs`. */
  orders: VMOrder[];
  hasSales: boolean;
  booths: OverviewBooth[];
};

/**
 * SGT day bounds of the overview. Today and yesterday ignore the plan's
 * `statsSince`; `weekStartMs` is null when the plan cannot show a whole week.
 */
export function overviewWindow(plan: Entitlement, now: Date) {
  const todayStartMs = Date.parse(sgtStartOfDayIso(now));
  const yesterdayStartMs = Date.parse(sgtYesterdayStartIso(now));
  const start = todayStartMs - 6 * DAY_MS;
  const wholeWeek =
    plan.statsRanges.includes("7d") &&
    (!plan.statsSince || Date.parse(plan.statsSince) <= start);
  const weekStartMs = wholeWeek ? start : null;
  return {
    todayStartMs,
    yesterdayStartMs,
    weekStartMs,
    /* The oldest instant the orders read has to reach. */
    sinceMs: weekStartMs ?? yesterdayStartMs,
  };
}

export function buildOverview(input: OverviewInput): Overview {
  const { plan, now, orders, booths } = input;
  const { todayStartMs, yesterdayStartMs, weekStartMs } = overviewWindow(
    plan,
    now,
  );
  // A cancelled order paid for still counts: the hub subtracts its refund.
  const sales = orders.filter((o) =>
    o.status === "cancelled"
      ? o.payment_status === "confirmed"
      : isRevenueOrder(o),
  );
  const totalIn = (from: number, to = Infinity): DayTotal => {
    const rows = sales.filter((o) => {
      const at = Date.parse(o.created_at);
      return at >= from && at < to;
    });
    return {
      cents: rows.reduce((sum, o) => sum + o.total_cents, 0),
      count: rows.length,
    };
  };
  const servable = servableBoothIds(booths, plan);

  return {
    sales: {
      today: totalIn(todayStartMs),
      yesterday: totalIn(yesterdayStartMs, todayStartMs),
      week: weekStartMs === null ? null : totalIn(weekStartMs),
    },
    has_sales: input.hasSales,
    setup: {
      has_booth: booths.length > 0,
      has_menu: booths.some((b) => parseMenuItems(b.menu_items).length > 0),
      // Ordering needs both, as `place_order` does.
      booth_open: booths.some(
        (b) =>
          servable.has(b.id) &&
          isBoothOpen(
            { is_active: b.is_active, hours: parseBoothHours(b.hours) },
            now.toISOString(),
          ),
      ),
    },
  };
}

async function readHasSales(supabase: ServiceClient, boothIds: string[]) {
  for (let offset = 0; offset < boothIds.length; offset += 100) {
    const { data, error } = await supabase
      .from("orders")
      .select("id")
      .in("booth_id", boothIds.slice(offset, offset + 100))
      .eq("is_test", false)
      .or(REAL_ORDER_FILTER)
      // The same sale rule as `buildOverview`; `payment_status` is NOT NULL.
      .or(
        "payment_status.eq.confirmed,and(payment_status.eq.not_required,status.neq.cancelled)",
      )
      .limit(1);
    if (error || !data) throw new Error(error?.message ?? "data missing");
    if (data.length > 0) return true;
  }
  return false;
}

/**
 * The hub's overview figures, or null when any read fails: a partial answer
 * would show a failed read as zero or false. Never rejects, so metrics still go
 * out.
 */
export async function readOverview(
  supabase: ServiceClient,
  vendorId: string,
  input: {
    plan: Entitlement;
    now: Date;
    boothIds: string[];
    orders: Promise<VMOrder[]>;
  },
): Promise<Overview | null> {
  const { plan, now, boothIds } = input;
  try {
    // The service role bypasses RLS, so every read is scoped to the vendor here.
    const [orders, hasSales, booths] = await Promise.all([
      input.orders,
      readHasSales(supabase, boothIds),
      readAllRows<OverviewBooth>((from, to) =>
        supabase
          .from("booths")
          .select("id, is_active, created_at, hours, menu_items")
          .eq("vendor_id", vendorId)
          .order("id")
          .range(from, to),
      ),
    ]);
    return buildOverview({ plan, now, orders, hasSales, booths });
  } catch (error) {
    console.error(
      "merqo vendor-metrics: overview read failed",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}
