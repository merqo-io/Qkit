import { z } from "zod";
import { listDaysOut, type InsightOrder } from "@/lib/insights/day-summary";
import { rangeStartMs } from "@/lib/stats";
import { parseMenuItems, parseOrderItems } from "@/lib/schemas";
import { readAllRows } from "@/lib/supabase/read-all";
import { requireEntitledVendor } from "@/lib/supabase/get-entitlement";
import { createServerClient } from "@/lib/supabase/server";
import { Overview } from "./overview";
import { alignToBusinessDay, buildOverview, pickDay } from "./overview-model";

const UUID = z.string().uuid();

/** Enough history for the date list, the "usually" columns and the comparison. */
const HISTORY_DAYS = 90;
const MS_PER_DAY = 86_400_000;

export async function OverviewData({
  day,
  booth,
  nowMs,
}: {
  day?: string;
  booth?: string;
  nowMs: number;
}) {
  const { vendor, entitlement } = await requireEntitledVendor();
  const supabase = await createServerClient();

  const booths = await readAllRows((from, to) =>
    supabase
      .from("booths")
      .select("id, menu_items")
      .eq("vendor_id", vendor.id)
      .order("created_at", { ascending: true })
      .order("id")
      .range(from, to),
  );
  const requestedBooth = UUID.safeParse(booth);
  const boothId =
    requestedBooth.success && booths.some((b) => b.id === requestedBooth.data)
      ? requestedBooth.data
      : undefined;
  const scope = boothId ? booths.filter((b) => b.id === boothId) : booths;

  const floorMs = entitlement.statsSince
    ? Date.parse(entitlement.statsSince)
    : 0;
  const widest = entitlement.statsRanges.at(-1) ?? "24h";
  const sinceMs = alignToBusinessDay(
    Math.max(
      rangeStartMs(widest, nowMs, floorMs),
      nowMs - HISTORY_DAYS * MS_PER_DAY,
    ),
  );

  const rows =
    scope.length === 0
      ? []
      : await readAllRows((from, to) =>
          supabase
            .from("orders")
            .select(
              "id, order_number, status, total_cents, items, created_at, ready_at, payment_status, payment_method_kind",
            )
            .in(
              "booth_id",
              scope.map((b) => b.id),
            )
            .gte("created_at", new Date(sinceMs).toISOString())
            .order("id")
            .range(from, to),
        );

  const orders: InsightOrder[] = rows.map((r) => ({
    ...r,
    items: parseOrderItems(r.items),
  }));
  const days = listDaysOut(orders).map((d) => d.day);
  const selected = pickDay(day, days);

  if (selected === null) {
    return (
      <p className="text-sm text-muted-foreground">
        No orders yet. Your first day out will show up here.
      </p>
    );
  }

  const menuItemNames = [
    ...new Set(
      scope.flatMap((b) => parseMenuItems(b.menu_items).map((m) => m.name)),
    ),
  ];
  return (
    <Overview
      model={buildOverview({ orders, day: selected, menuItemNames, boothId })}
    />
  );
}
