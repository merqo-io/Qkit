import type { ServiceClient } from "@/lib/ops-events";
import {
  buildOrderSearchPlan,
  BOOTH_SEARCH_CAP,
  ORDER_PAGE_SIZE,
  type OrderSearchParams,
  type OrderSearchPlan,
} from "@/lib/admin/order-inspector";
import { vendorStallNames } from "@/lib/admin/vendor-names";
import { resolveOrderDisplay } from "@/lib/order-display";
import { boardSettingsSchema } from "@/lib/schemas";
import { displayOrderNumber } from "@/lib/orders";
import { numberingBaselinesByBooth } from "@/lib/daily-order-number";
import { baselineFor } from "@/lib/numbering-baselines";

export type OrderListRow = {
  id: string;
  booth_id: string;
  boothName: string;
  order_number: string | null;
  customerNumber: string | null;
  status: string;
  total_cents: number;
  payment_status: string;
  print_status: string;
  created_at: string;
};

export type OrderSearchResult = {
  rows: OrderListRow[];
  hasNext: boolean;
  boothCapped: boolean;
};

async function resolveBoothIds(
  supabase: ServiceClient,
  plan: OrderSearchPlan,
): Promise<{ ids: string[] | null; capped: boolean }> {
  if (plan.boothId) return { ids: [plan.boothId], capped: false };
  if (!plan.boothNameLike) return { ids: null, capped: false };
  const { data, error } = await supabase
    .from("booths")
    .select("id")
    .ilike("name", `%${plan.boothNameLike}%`)
    .limit(BOOTH_SEARCH_CAP + 1);
  if (error) throw new Error("Could not search booths");
  const rows = data ?? [];
  return {
    ids: rows.slice(0, BOOTH_SEARCH_CAP).map((b) => b.id),
    capped: rows.length > BOOTH_SEARCH_CAP,
  };
}

async function boothInfo(
  supabase: ServiceClient,
  boothIds: string[],
): Promise<Map<string, { name: string; vendorId: string }>> {
  const info = new Map<string, { name: string; vendorId: string }>();
  const ids = [...new Set(boothIds)];
  if (ids.length === 0) return info;
  const { data } = await supabase
    .from("booths")
    .select("id, name, vendor_id")
    .in("id", ids);
  for (const b of data ?? [])
    info.set(b.id, { name: b.name, vendorId: b.vendor_id });
  return info;
}

/**
 * Customer-facing numbers for a page of orders, one read per table instead of
 * per row. Mirrors resolveOrderDisplay: only vendors with the daily reset on
 * get a rank, and any failure leaves the row showing just its raw number.
 */
async function customerNumbers(
  supabase: ServiceClient,
  orders: {
    id: string;
    booth_id: string;
    order_number: string | null;
    created_at: string;
  }[],
  info: Map<string, { name: string; vendorId: string }>,
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  try {
    const vendorIds = [...new Set([...info.values()].map((b) => b.vendorId))];
    if (vendorIds.length === 0) return result;
    const { data: vendors } = await supabase
      .from("vendors")
      .select("id, board_settings")
      .in("id", vendorIds);
    const resetVendors = new Set(
      (vendors ?? [])
        .filter((v) => {
          const parsed = boardSettingsSchema.safeParse(v.board_settings);
          return parsed.success && parsed.data.daily_order_number_reset;
        })
        .map((v) => v.id),
    );
    const resetBooths = [...info.entries()]
      .filter(([, b]) => resetVendors.has(b.vendorId))
      .map(([id]) => id);
    if (resetBooths.length === 0) return result;
    const baselines = await numberingBaselinesByBooth(supabase, resetBooths);
    for (const o of orders) {
      if (!o.order_number || !resetBooths.includes(o.booth_id)) continue;
      result.set(
        o.id,
        displayOrderNumber(
          o.order_number,
          baselineFor(o.created_at, baselines[o.booth_id]),
        ),
      );
    }
  } catch (err) {
    console.error(
      "admin orders: display-number read failed",
      err instanceof Error ? err.message : err,
    );
    result.clear();
  }
  return result;
}

/**
 * Newest-first order search. Caller must have passed `requireAdmin`; the
 * service client is needed because the filters span every vendor's booths.
 * Fetches one extra row to learn whether a next page exists.
 */
export async function searchOrders(
  supabase: ServiceClient,
  params: OrderSearchParams,
): Promise<OrderSearchResult> {
  const plan = buildOrderSearchPlan(params);

  const { ids: boothIds, capped: boothCapped } = await resolveBoothIds(
    supabase,
    plan,
  );
  if (boothIds !== null && boothIds.length === 0)
    return { rows: [], hasNext: false, boothCapped };
  if (!plan.idEq && params.q !== "" && plan.orderNumbers.length === 0)
    return { rows: [], hasNext: false, boothCapped };

  let query = supabase
    .from("orders")
    .select(
      "id, booth_id, order_number, status, total_cents, payment_status, print_status, created_at",
    )
    .order("created_at", { ascending: false })
    .order("id")
    .range(plan.rangeFrom, plan.rangeTo);
  if (plan.idEq) query = query.eq("id", plan.idEq);
  else if (plan.orderNumbers.length > 0)
    query = query.in("order_number", plan.orderNumbers);
  if (boothIds) query = query.in("booth_id", boothIds);
  if (plan.createdFrom) query = query.gte("created_at", plan.createdFrom);
  if (plan.createdBefore) query = query.lt("created_at", plan.createdBefore);

  const { data, error } = await query;
  if (error) throw new Error("Could not search orders");
  const page = (data ?? []).slice(0, ORDER_PAGE_SIZE);

  const info = await boothInfo(
    supabase,
    page.map((o) => o.booth_id),
  );
  const numbers = await customerNumbers(supabase, page, info);
  return {
    rows: page.map((o) => ({
      ...o,
      boothName: info.get(o.booth_id)?.name ?? "Unknown booth",
      customerNumber: numbers.get(o.id) ?? null,
    })),
    hasNext: (data ?? []).length > ORDER_PAGE_SIZE,
    boothCapped,
  };
}

export async function loadOrderDetail(supabase: ServiceClient, id: string) {
  const { data: order, error } = await supabase
    .from("orders")
    .select(
      "id, booth_id, order_number, customer_name, items, status, total_cents, discount_code, discount_label, discount_cents, payment_status, payment_method_kind, paid_at, print_status, print_status_updated_at, created_at, ready_at, completed_at, updated_at, source, auto_completed, cancel_reason",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Could not load order");
  if (!order) return null;

  const [boothRes, events, notification, subs, ops] = await Promise.all([
    supabase
      .from("booths")
      .select("id, vendor_id, name, payment, paykit_booking_id, print_enabled")
      .eq("id", order.booth_id)
      .maybeSingle(),
    supabase
      .from("order_status_events")
      .select("id, from_status, to_status, actor, created_at")
      .eq("order_id", id)
      .order("created_at")
      .limit(200),
    supabase
      .from("order_ready_notifications")
      .select("sent_at, delivered_at, first_tapped_at, tap_count")
      .eq("order_id", id)
      .maybeSingle(),
    supabase
      .from("order_push_subscriptions")
      .select("endpoint, tag, created_at")
      .eq("order_id", id)
      .limit(50),
    supabase
      .from("ops_events")
      .select("id, vendor_id, kind, ref, code, created_at")
      .eq("ref", id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  for (const r of [boothRes, events, notification, subs, ops])
    if (r.error) throw new Error("Could not load order details");

  const booth = boothRes.data;
  const vendorNames = booth
    ? await vendorStallNames(supabase, [booth.vendor_id])
    : new Map<string, string>();
  const customerNumber =
    booth && order.order_number
      ? await resolveOrderDisplay(supabase, booth.id, booth.vendor_id, {
          orderNumber: order.order_number,
          createdAt: order.created_at,
        })
      : null;

  return {
    order,
    booth,
    customerNumber,
    vendorName: booth ? (vendorNames.get(booth.vendor_id) ?? null) : null,
    events: events.data ?? [],
    notification: notification.data,
    subs: subs.data ?? [],
    opsEvents: ops.data ?? [],
    vendorNames,
  };
}

export async function loadOpsEvents(
  supabase: ServiceClient,
  filter: { kind?: string; vendor?: string },
  sinceIso: string,
  limit: number,
) {
  let query = supabase
    .from("ops_events")
    .select("id, vendor_id, kind, ref, code, created_at")
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (filter.kind === "webhook_rejected" || filter.kind === "action_error")
    query = query.eq("kind", filter.kind);
  if (filter.vendor) query = query.eq("vendor_id", filter.vendor);
  const { data, error } = await query;
  if (error) throw new Error("Could not load ops events");
  const rows = data ?? [];
  const vendorNames = await vendorStallNames(
    supabase,
    rows.map((r) => r.vendor_id),
  );
  return { rows, vendorNames };
}
