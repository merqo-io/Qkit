import {
  sliceAdminPage,
  type AdminVendorListState,
  type AdminVendorRow,
  type AuditLogEntry,
} from "@merqo/ui/admin";
import type { SupabaseClient } from "@supabase/supabase-js";
import { unstable_rethrow } from "next/navigation";
import { isVendorWritten, listActivity } from "@/lib/admin-activity";
import { checksForBooth } from "@/lib/admin/booth-inspector";
import {
  buildVendorHealth,
  passHoursLeft,
  statusRank,
  type VendorLite,
  type VendorStatus,
} from "@/lib/admin/vendor-health";
import { summarizeVendors } from "@/lib/admin/stats";
import { UNKNOWN_VENDOR, vendorStallNames } from "@/lib/admin/vendor-names";
import type { MerqoSupportMessagesSchema } from "@/lib/merqo/support";
import { resolveEntitlement, storedFromRow, type Tier } from "@/lib/plan";
import { uuidSchema } from "@/lib/schemas";
import { pctChange } from "@/lib/stats";
import { readAllRows } from "@/lib/supabase/read-all";
import { createServerClient, createServiceClient } from "@/lib/supabase/server";
import { MS_PER_DAY } from "@/lib/utils";

/** The statuses the list filters by, most urgent first. */
export const VENDOR_STATUSES: readonly VendorStatus[] = [
  "attention",
  "expiring",
  "stuck",
  "quiet",
  "new",
  "healthy",
];
const AT_RISK: readonly VendorStatus[] = ["attention", "expiring", "stuck"];

const RECENT_ORDER_LIMIT = 10;
const VENDOR_ACTIVITY_LIMIT = 10;
const BOOTHS_PER_ORDER_READ = 100;

const ENTITLEMENT_COLUMNS =
  "tier, founder, stats_window, event_pass_starts_at, event_pass_ends_at, valid_until";

/** A failed read becomes the page's failed state; `notFound()` still passes. */
export function loadFailed(error: unknown): null {
  unstable_rethrow(error);
  console.error("admin vendor read failed", error);
  return null;
}

// merqo.support_messages' SELECT policy gates on merqo.merqo_team membership,
// not qkit.admins, so the session client would return no rows to a QKit admin.
// Vendor profiles are hidden from it too.
async function clients() {
  const supabase = await createServerClient();
  const merqo =
    (await createServiceClient()) as unknown as SupabaseClient<MerqoSupportMessagesSchema>;
  return { supabase, merqo };
}

export type AdminVendorListRow = AdminVendorRow & {
  status: VendorStatus;
  tier: Tier;
  createdAt: string;
  passHoursLeft: number | null;
  orders7d: number;
  lastOrderAt: string | null;
  boothCount: number;
};

export type VendorFleet = {
  total: number;
  atRisk: number;
  onPass: number;
  new7d: number;
  signupsChange: number | null;
};

/** Every vendor with their status, and the figures that need them all. */
async function readFleet(now: number) {
  const { supabase, merqo } = await clients();
  const [vendors, entitlements, booths, orders, messages] = await Promise.all([
    readAllRows((from, to) =>
      supabase
        .from("vendors")
        .select("id, created_at")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    readAllRows((from, to) =>
      supabase
        .from("vendor_entitlements")
        .select(`vendor_id, ${ENTITLEMENT_COLUMNS}`)
        .order("vendor_id")
        .range(from, to),
    ),
    readAllRows((from, to) =>
      supabase
        .from("booths")
        .select("id, vendor_id, created_at")
        .order("id")
        .range(from, to),
    ),
    readAllRows((from, to) =>
      supabase
        .from("orders")
        .select("booth_id, status, created_at")
        .order("id")
        .range(from, to),
    ),
    readAllRows((from, to) =>
      merqo
        .schema("merqo")
        .from("support_messages")
        .select("user_id")
        .eq("kit_slug", "qkit")
        .eq("status", "open")
        .order("id")
        .range(from, to),
    ),
  ]);
  const stallNames = await vendorStallNames(
    merqo,
    vendors.map((v) => v.id),
  );

  const entitlementByVendor = new Map(
    entitlements.map((r) => [
      r.vendor_id,
      resolveEntitlement(storedFromRow(r), now),
    ]),
  );
  const lites: VendorLite[] = vendors.map((v) => {
    const entitlement = entitlementByVendor.get(v.id);
    return {
      id: v.id,
      paid: (entitlement?.tier ?? "free") !== "free",
      created_at: v.created_at,
      passExpiresAt: entitlement?.eventPass?.running
        ? entitlement.eventPass.endsAt
        : null,
    };
  });
  const health = buildVendorHealth(
    {
      vendors: lites,
      booths,
      orders,
      openMessageVendorIds: new Set(messages.map((m) => m.user_id)),
    },
    now,
  );

  const all: AdminVendorListRow[] = lites.map((v) => {
    const h = health.get(v.id)!;
    return {
      id: v.id,
      name: stallNames.get(v.id) ?? UNKNOWN_VENDOR,
      href: `/admin/vendors/${v.id}`,
      status: h.status,
      tier: entitlementByVendor.get(v.id)?.tier ?? "free",
      createdAt: v.created_at,
      passHoursLeft: passHoursLeft(v.passExpiresAt, now),
      orders7d: h.orders7d,
      lastOrderAt: h.lastOrderAt,
      boothCount: h.boothCount,
    };
  });

  return { lites, all };
}

function fleetFigures(
  lites: VendorLite[],
  all: AdminVendorListRow[],
  now: number,
): VendorFleet {
  const summary = summarizeVendors(lites, now);
  const cutoff7d = new Date(now - 7 * MS_PER_DAY).toISOString();
  const cutoff14d = new Date(now - 14 * MS_PER_DAY).toISOString();
  const priorSignups = lites.filter(
    (v) => v.created_at >= cutoff14d && v.created_at < cutoff7d,
  ).length;

  return {
    total: summary.total,
    atRisk: all.filter((v) => AT_RISK.includes(v.status)).length,
    onPass: lites.filter((v) => v.passExpiresAt).length,
    new7d: summary.new7d,
    signupsChange: pctChange(summary.new7d, priorSignups),
  };
}

/**
 * One page of vendors, most urgent first, plus fleet figures over all of them.
 * Every vendor is built before paging because status is derived in code and
 * stall names live outside QKit's tables, so neither can be filtered in SQL.
 */
export async function listVendors(
  { q, status, page }: AdminVendorListState,
  now: number = Date.now(),
): Promise<{
  rows: AdminVendorListRow[];
  total: number;
  fleet: VendorFleet;
}> {
  const { lites, all } = await readFleet(now);
  const needle = q.toLowerCase();
  const matching = all
    .filter(
      (v) =>
        (!status || v.status === status) &&
        (!needle ||
          v.id.includes(needle) ||
          (v.name !== UNKNOWN_VENDOR && v.name.toLowerCase().includes(needle))),
    )
    .sort(
      (a, b) =>
        statusRank(a.status) - statusRank(b.status) ||
        b.createdAt.localeCompare(a.createdAt),
    );

  return {
    ...sliceAdminPage(matching, page),
    fleet: fleetFigures(lites, all, now),
  };
}

/** Null when the log cannot be read, so the page can keep everything else. */
async function readVendorActivity(
  vendorId: string,
): Promise<AuditLogEntry[] | null> {
  const activity = await listActivity({
    action: null,
    from: null,
    to: null,
    page: 1,
    vendor: vendorId,
  });
  if (!activity) return null;
  return (
    activity.rows
      .slice(0, VENDOR_ACTIVITY_LIMIT)
      // On a vendor's own rows the actor is that vendor's email, which this
      // page does not show.
      .map((entry) =>
        isVendorWritten(entry.action) && entry.actor !== "merqo (system)"
          ? { ...entry, actor: "Vendor" }
          : entry,
      )
  );
}

export type VendorDetail = NonNullable<Awaited<ReturnType<typeof loadVendor>>>;

/** The vendor's rows, or undefined for an id that is not a vendor. */
async function readVendorRows(
  { supabase, merqo }: Awaited<ReturnType<typeof clients>>,
  id: string,
) {
  const [vendorRes, booths, entitlementRes, messages] = await Promise.all([
    supabase
      .from("vendors")
      .select("id, created_at, showcase_on_landing, board_settings")
      .eq("id", id)
      .maybeSingle(),
    readAllRows((from, to) =>
      supabase
        .from("booths")
        .select(
          "id, vendor_id, name, short_code, is_active, created_at, hours, menu_items, payment, paykit_booking_id, print_enabled, pickup_scan_enabled, walkup_default, requires_arrival_confirm, daily_cup_cap, max_items_per_order",
        )
        .eq("vendor_id", id)
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("vendor_entitlements")
      .select(ENTITLEMENT_COLUMNS)
      .eq("vendor_id", id)
      .maybeSingle(),
    readAllRows((from, to) =>
      merqo
        .schema("merqo")
        .from("support_messages")
        .select("id, category, body, status, created_at")
        .eq("kit_slug", "qkit")
        .eq("user_id", id)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);
  if (vendorRes.error || entitlementRes.error) {
    throw new Error("Could not load vendor");
  }
  const vendor = vendorRes.data;
  if (!vendor) return undefined;

  const boothIds = booths.map((b) => b.id);
  const orders = [];
  for (let i = 0; i < boothIds.length; i += BOOTHS_PER_ORDER_READ) {
    const batch = boothIds.slice(i, i + BOOTHS_PER_ORDER_READ);
    orders.push(
      ...(await readAllRows((from, to) =>
        supabase
          .from("orders")
          .select("id, order_number, booth_id, status, total_cents, created_at")
          .in("booth_id", batch)
          .order("id")
          .range(from, to),
      )),
    );
  }
  return {
    vendor,
    booths,
    orders,
    messages,
    entitlementRow: entitlementRes.data,
  };
}

/**
 * One vendor for their admin page, reading only their rows and writing
 * nothing. Undefined for an id that is not a vendor. Throws on a failed read,
 * except the activity log's, which leaves `activity` null.
 */
export async function loadVendor(rawId: string, now: number = Date.now()) {
  const parsed = uuidSchema.safeParse(rawId);
  if (!parsed.success) return undefined;
  // The database matches either case, but the name lookup is keyed by the
  // lower-case form it returns.
  const id = parsed.data.toLowerCase();
  const db = await clients();
  const rows = await readVendorRows(db, id);
  if (!rows) return undefined;
  const { vendor, booths, orders, messages, entitlementRow } = rows;
  const [names, activity] = await Promise.all([
    vendorStallNames(db.merqo, [id]),
    readVendorActivity(id),
  ]);

  const entitlement = resolveEntitlement(
    entitlementRow ? storedFromRow(entitlementRow) : null,
    now,
  );
  const passExpiresAt = entitlement.eventPass?.running
    ? entitlement.eventPass.endsAt
    : null;
  const paid = entitlement.tier !== "free";
  const health = buildVendorHealth(
    {
      vendors: [{ id, paid, created_at: vendor.created_at, passExpiresAt }],
      booths: booths.map((b) => ({
        id: b.id,
        vendor_id: id,
        created_at: b.created_at,
      })),
      orders,
      openMessageVendorIds: new Set(
        messages.some((m) => m.status === "open") ? [id] : [],
      ),
    },
    now,
  ).get(id)!;

  const live = orders.filter((o) => o.status !== "cancelled");
  const earliest = (rows: { created_at: string }[]) =>
    rows.reduce<string | null>(
      (min, r) => (min === null || r.created_at < min ? r.created_at : min),
      null,
    );
  const boothNames = new Map(booths.map((b) => [b.id, b.name]));

  return {
    id,
    name: names.get(id) ?? UNKNOWN_VENDOR,
    status: health.status,
    concerns: health.concerns,
    createdAt: vendor.created_at,
    showcased: vendor.showcase_on_landing,
    entitlement,
    paid,
    passHoursLeft: passHoursLeft(passExpiresAt, now),
    orderCount: health.orderCount,
    revenueCents: live.reduce((sum, o) => sum + o.total_cents, 0),
    daysSinceLastOrder: health.lastOrderAt
      ? Math.round((now - Date.parse(health.lastOrderAt)) / MS_PER_DAY)
      : null,
    firstBoothAt: earliest(booths),
    firstOrderAt: earliest(live),
    booths: booths.map((b) => {
      const checks = checksForBooth({
        booth: b,
        siblings: booths,
        boardSettings: vendor.board_settings,
        entitlement,
      });
      return {
        id: b.id,
        name: b.name,
        isActive: b.is_active,
        errors: checks.filter((c) => c.severity === "error").length,
        warnings: checks.filter((c) => c.severity === "warn").length,
      };
    }),
    recentOrders: [...orders]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, RECENT_ORDER_LIMIT)
      .map((o) => ({ ...o, boothName: boothNames.get(o.booth_id) ?? "Booth" })),
    messages,
    activity,
  };
}
