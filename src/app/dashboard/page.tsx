import { readArrivalMethods } from "@/lib/arrival-method";
import { CheckInBoothsProvider } from "@/components/board/check-in-booths";
import { PageContainer } from "@merqo/ui";
import { createServerClient } from "@/lib/supabase/server";
import { effectiveCardTheme } from "@/lib/card-theme";
import { requireEntitledVendor } from "@/lib/supabase/get-entitlement";
import { parseBoothHours, parseMenuItems } from "@/lib/schemas";
import { buildOptionCodes, type OptionCodes } from "@/lib/ticket";
import { servableBoothIds, isBoothPaused } from "@/lib/booth/access";
import { isBoothOpen } from "@/lib/hours";
import { BOARD_ORDER_COLUMNS } from "@/lib/orders";
import { readAllRows } from "@/lib/supabase/read-all";
import { readKeysetRows } from "@/lib/supabase/read-keyset";
import type { NumberingState } from "@/lib/daily-order-number";
import { numberingStateForOwnBooths } from "@/lib/own-booth-numbering";
import { sgtStartOfDayIso } from "@/lib/tz";
import { checklistBoothOf, vendorHasOrders } from "./setup-checklist-data";
import { RealtimeOrderBoard } from "./realtime-order-board";
import { SetupChecklist } from "./setup-checklist";
import type { BoardOrder } from "@/lib/types";

export const revalidate = 0;

/** Decorative cup counts; the database trigger enforces the actual capacity. */
async function loadCupsToday(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  boothIds: string[],
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (let offset = 0; offset < boothIds.length; offset += 8) {
    const results = await Promise.allSettled(
      boothIds.slice(offset, offset + 8).map(async (id) => {
        const { data, error } = await supabase.rpc("booth_cups_today", {
          p_booth_id: id,
        });
        if (error) {
          console.error("dashboard booth_cups_today failed", error.message);
          return null;
        }
        return typeof data === "number" ? ([id, data] as const) : null;
      }),
    );
    for (const row of results) {
      if (row.status === "fulfilled" && row.value)
        counts[row.value[0]] = row.value[1];
      else if (row.status === "rejected")
        console.error("dashboard booth_cups_today request failed");
    }
  }
  return counts;
}

// tours_seen is JSON, so a malformed row (string, number, array) must read as
// "not seen" instead of throwing on the dashboard's main page.
// The booths whose tickets offer "Customer is here". An unreadable method only
// hides it: the board still loads.
async function loadCheckInBoothIds(
  supabase: Parameters<typeof readArrivalMethods>[0],
  booths: { id: string; requires_arrival_confirm: boolean }[],
): Promise<string[]> {
  const methods = await readArrivalMethods(
    supabase,
    booths.filter((b) => b.requires_arrival_confirm).map((b) => b.id),
  );
  return Object.keys(methods ?? {}).filter((id) => methods?.[id] === "qr_scan");
}

function hasSeenOrdersTour(toursSeen: unknown): boolean {
  return (
    typeof toursSeen === "object" &&
    toursSeen !== null &&
    Object.hasOwn(toursSeen, "orders")
  );
}

export default async function DashboardPage() {
  // Reuse the entitlement cache the layout already primed (same React.cache),
  // so this doesn't add a second vendor-row round-trip via getVendor.
  const { vendor, entitlement } = await requireEntitledVendor();

  const supabase = await createServerClient();

  const boothQuery = supabase
    .from("booths")
    .select(
      "id, name, is_active, hours, walkup_default, daily_cup_cap, menu_items, requires_arrival_confirm, pickup_scan_enabled, print_enabled, cap_reset_at, created_at, payment",
    )
    .eq("vendor_id", vendor.id)
    .order("created_at", { ascending: true })
    .order("id");
  const { booths, boothErr } = await readAllRows((from, to) =>
    boothQuery.range(from, to),
  )
    .then((rows) => ({ booths: rows, boothErr: false }))
    .catch(() => {
      console.error("dashboard booths read failed");
      return { booths: [], boothErr: true };
    });

  const boothIds = (booths ?? []).map((b) => b.id);
  const cupsToday = await loadCupsToday(
    supabase,
    (booths ?? [])
      .filter((b) => b.daily_cup_cap !== null && b.daily_cup_cap !== undefined)
      .map((b) => b.id),
  );

  // Open/closed as of this request (SGT); revalidate=0 re-evaluates on nav.
  const nowIso = new Date().toISOString();
  // Each booth's short codes for option choices, read out of its menu here so
  // the board gets a small lookup rather than every menu, photos and all.
  const optionCodes: Record<string, OptionCodes> = {};
  for (const b of booths ?? []) {
    const codes = buildOptionCodes(parseMenuItems(b.menu_items));
    if (Object.keys(codes).length > 0) optionCodes[b.id] = codes;
  }

  const servable = servableBoothIds(booths ?? [], entitlement);
  const boothViews = (booths ?? []).map((b) => ({
    id: b.id,
    name: b.name,
    is_active: b.is_active,
    open: isBoothOpen(
      { is_active: b.is_active, hours: parseBoothHours(b.hours) },
      nowIso,
    ),
    over_limit: isBoothPaused(b, servable),
    walkup_default: b.walkup_default,
    requires_arrival_confirm: b.requires_arrival_confirm,
    pickup_scan_enabled: b.pickup_scan_enabled,
    prints_labels: b.print_enabled && entitlement.counterOps,
    daily_cup_cap: b.daily_cup_cap,
    cups_today: cupsToday[b.id] ?? 0,
    has_item_limits: parseMenuItems(b.menu_items).some(
      (item) => typeof item.stock === "number",
    ),
  }));

  const checkInBoothIds = await loadCheckInBoothIds(supabase, booths ?? []);

  let orders: BoardOrder[] = [];
  let ordersErr = null;
  if (boothIds.length) {
    try {
      const completeOrders: BoardOrder[] = [];
      for (let offset = 0; offset < boothIds.length; offset += 100) {
        const query = supabase
          .from("orders")
          .select(BOARD_ORDER_COLUMNS)
          .in("booth_id", boothIds.slice(offset, offset + 100))
          .not("status", "in", "(completed,cancelled)")
          .order("id");
        completeOrders.push(
          ...(
            await readKeysetRows((afterId) => {
              if (afterId !== null) query.gt("id", afterId);
              return query.limit(1000);
            })
          ).filter(
            (o) => o.order_number !== null && o.order_number !== undefined,
          ),
        );
      }
      orders = completeOrders;
    } catch {
      ordersErr = true;
      console.error("dashboard orders read failed");
    }
  }

  const hasOrders = await vendorHasOrders(
    supabase,
    boothIds,
    orders.some((o) => !o.is_test),
    Boolean(ordersErr),
  );
  const checklistBooth = checklistBoothOf(booths[0], boothViews[0]);

  // A read error must not masquerade as an empty board — a vendor could think
  // the queue is clear when it isn't. Surface a retry banner instead.
  const loadError = Boolean(boothErr) || Boolean(ordersErr);

  // boothIds come from the RLS-scoped booths read above, so the service client
  // reads only this vendor's booths, exactly as the customer status page does.
  const {
    baselines: dailyOrderNumberBaselines,
    starts: serviceStarts,
    degraded,
  }: NumberingState = vendor.board_settings.daily_order_number_reset
    ? await numberingStateForOwnBooths(boothIds)
    : { baselines: {}, starts: {} };
  const baselinesDayStart = sgtStartOfDayIso();

  return (
    <PageContainer width="full">
      <>
        {boothErr ? null : (
          <SetupChecklist
            booth={checklistBooth}
            hasOrders={hasOrders}
            ordersTourSeen={hasSeenOrdersTour(vendor.tours_seen)}
          />
        )}
        <CheckInBoothsProvider boothIds={checkInBoothIds}>
          <RealtimeOrderBoard
            booths={boothViews}
            initialOrders={orders}
            boardSettings={vendor.board_settings}
            loadError={loadError}
            numbersDegraded={Boolean(degraded)}
            dailyOrderNumberBaselines={dailyOrderNumberBaselines}
            baselinesDayStart={baselinesDayStart}
            serviceStarts={serviceStarts}
            optionCodes={optionCodes}
            cardTheme={effectiveCardTheme(
              vendor.card_theme,
              entitlement.cardThemes,
            )}
          />
        </CheckInBoothsProvider>
      </>
    </PageContainer>
  );
}
