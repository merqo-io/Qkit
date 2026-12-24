import { z } from "zod";
import { EmptyState } from "@merqo/ui";
import { listDaysOut } from "@/lib/insights/day-summary";
import { rangeStartMs } from "@/lib/stats";
import { parseMenuItems } from "@/lib/schemas";
import { readAllRows } from "@/lib/supabase/read-all";
import { requireEntitledVendor } from "@/lib/supabase/get-entitlement";
import { createServerClient } from "@/lib/supabase/server";
import { Overview } from "./overview";
import { fetchInsightOrders, hasAnyOrder } from "./overview-orders";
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
  const [{ vendor, entitlement }, supabase] = await Promise.all([
    requireEntitledVendor(),
    createServerClient(),
  ]);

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

  const orders = await fetchInsightOrders(
    supabase,
    scope.map((b) => b.id),
    new Date(sinceMs).toISOString(),
  );
  const days = listDaysOut(orders).map((d) => d.day);
  const selected = pickDay(day, days);

  if (selected === null) {
    const hasEarlier = await hasAnyOrder(
      supabase,
      booths.map((b) => b.id),
    );
    return hasEarlier ? (
      <EmptyState title="No orders in this period" />
    ) : (
      <EmptyState
        title="No orders yet"
        description="Your first day out will show up here."
      />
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
