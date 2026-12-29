import {
  ADMIN_PAGE_SIZE,
  adminActivityRange,
  adminAuditEntry,
  type AdminActivityState,
  type AuditLogEntry,
} from "@merqo/ui/admin";
import { formatMoney } from "@merqo/ui";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { vendorStallNames } from "@/lib/admin/vendor-names";
import type { MerqoSupportMessagesSchema } from "@/lib/merqo/support";
import { createServiceClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/types";

type Service = Awaited<ReturnType<typeof createServiceClient>>;
type Row = {
  id: string;
  admin_id: string;
  action: string;
  target_id: string | null;
  detail: Json | null;
  created_at: string;
};
type Detail = Partial<Record<string, Json>>;

const COLUMNS = "id, admin_id, action, target_id, detail, created_at";

// What `target_id` points at. Any other action has no target to name or link.
const VENDOR_ACTIONS = new Set([
  "qkit.support.resolve",
  "qkit.vendor.showcase",
  "resolve_support_message",
  "set_vendor_showcase",
  "merqo_vendor_provision",
  "set_plan",
  "grant_pass",
  "revoke_pass",
  "resolve_purchase_request",
]);
const ORDER_ACTIONS = new Set([
  "advance_order_status",
  "revert_order_advance",
  "restore_completed_order",
  "cancel_order",
  "no_show_order",
  "confirm_order_payment",
  "decline_order_payment",
  "confirm_payment_and_start",
]);

// The actions vendors write under their own id. Someone who is both staff and a
// vendor also has staff rows under that id, which are not the vendor's history.
const VENDOR_WRITTEN = [...ORDER_ACTIONS, "merqo_vendor_provision"].join(",");

/** Whether the vendor, or merqo acting as them, writes this action. */
export function isVendorWritten(action: string): boolean {
  return ORDER_ACTIONS.has(action) || action === "merqo_vendor_provision";
}

// Order and payment states, so free text in `from` or `to` is never shown.
const STATES = new Set([
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "completed",
  "cancelled",
  "not_required",
  "claimed",
]);

// `guid`: any id Postgres would hold, and nothing that could extend a filter.
const isUuid = (value: unknown): value is string =>
  z.guid().safeParse(value).success;

function detailOf({ detail }: Row): Detail {
  return detail !== null && typeof detail === "object" && !Array.isArray(detail)
    ? detail
    : {};
}

const idIn = (actions: Set<string>) => (row: Row) =>
  actions.has(row.action) && isUuid(row.target_id) ? row.target_id : null;
const vendorIdOf = idIn(VENDOR_ACTIONS);
const orderIdOf = idIn(ORDER_ACTIONS);

const stateName = (value: unknown) =>
  typeof value === "string" && STATES.has(value)
    ? value.replace(/_/g, " ")
    : null;

function yesNo(value: unknown, yes: string, no: string): string | null {
  if (typeof value !== "boolean") return null;
  return value ? yes : no;
}

const count = (value: unknown, label: string) =>
  typeof value === "number" ? `${label}: ${value}` : null;

const money = (value: unknown, label: string) =>
  typeof value === "number" ? `${label}: ${formatMoney(value)}` : null;

function moved(from: unknown, to: unknown): string | null {
  const before = stateName(from);
  const after = stateName(to);
  if (before && after) return `From ${before} to ${after}`;
  if (before) return `Was ${before}`;
  return after ? `Now ${after}` : null;
}

// An allowlist, so nothing else stored in `detail` is ever shown.
function summarise(row: Row): string {
  const detail = detailOf(row);
  const message = detail.banner_message;
  return [
    yesNo(detail.banner_enabled, "Banner on", "Banner off"),
    typeof message === "string" && message ? `Message: ${message}` : null,
    yesNo(
      detail.showcase_on_landing,
      "Shown on the landing page",
      "Hidden from the landing page",
    ),
    yesNo(detail.already_existed, "Already set up: yes", "Already set up: no"),
    moved(detail.from ?? detail.prevPaymentStatus, detail.to),
    row.action === "set_plan" && (detail.to === "free" || detail.to === "pro")
      ? `Plan: ${detail.to}`
      : null,
    count(detail.days, "Days"),
    count(detail.ended, "Passes ended"),
    money(detail.amount_cents, "Amount"),
    money(detail.event_pass_cents, "Event pass price"),
    money(detail.monthly_cents, "Monthly price"),
  ]
    .filter(Boolean)
    .join(", ");
}

/** Stall names for the ids that are vendors here; other ids are left out. */
async function vendorNames(service: Service, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const { data, error } = await service
    .from("vendors")
    .select("id")
    .in("id", [...new Set(ids)]);
  if (error) throw new Error(error.message);
  // An id that is no vendor gets no name, so nothing links to a vendor page
  // that does not exist.
  return vendorStallNames(
    service as unknown as SupabaseClient<MerqoSupportMessagesSchema>,
    data.map((vendor) => vendor.id),
  );
}

async function orderNumbers(service: Service, ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const { data, error } = await service
    .from("orders")
    .select("id, order_number")
    .in("id", [...new Set(ids)]);
  if (error) throw new Error(error.message);
  return new Map(data.map((order) => [order.id, order.order_number]));
}

// A deleted account has no email left to show, so its id stands in.
async function emailOf(service: Service, id: string): Promise<string | null> {
  const { data, error } = await service.auth.admin.getUserById(id);
  if (error && error.code !== "user_not_found") {
    console.error("admin activity user read failed", error.message);
  }
  return data.user?.email ?? null;
}

async function toEntries(
  service: Service,
  rows: Row[],
): Promise<AuditLogEntry[]> {
  const [names, orders, emails] = await Promise.all([
    vendorNames(
      service,
      rows.map(vendorIdOf).filter((id) => id !== null),
    ),
    orderNumbers(
      service,
      rows.map(orderIdOf).filter((id) => id !== null),
    ),
    Promise.all(
      [...new Set(rows.map((row) => row.admin_id))].map(
        async (id) => [id, await emailOf(service, id)] as const,
      ),
    ).then((pairs) => new Map(pairs)),
  ]);

  return rows.map((row) => {
    const vendorId = vendorIdOf(row);
    const vendor = names.get(vendorId ?? "");
    const orderId = orderIdOf(row);
    const orderNumber = orders.get(orderId ?? "");
    const order =
      orderNumber === undefined ? undefined : `Order #${orderNumber}`;
    const targeted =
      VENDOR_ACTIONS.has(row.action) || ORDER_ACTIONS.has(row.action);
    const entry = adminAuditEntry({
      ...row,
      // `merqo_system` rows carry the vendor's own id as `admin_id`.
      actor:
        detailOf(row).actor === "merqo_system"
          ? "merqo (system)"
          : emails.get(row.admin_id),
      target: targeted ? (vendor ?? order ?? row.target_id) : null,
      summary: summarise(row),
    });
    if (vendor !== undefined) {
      return { ...entry, targetHref: `/admin/vendors/${vendorId}` };
    }
    return order ? { ...entry, targetHref: `/admin/orders/${orderId}` } : entry;
  });
}

/**
 * One newest-first page of the audit log, filtered and counted in SQL, or null
 * when it cannot be read. A vendor value that is not a UUID gives no rows, never
 * the whole log.
 */
export async function listActivity(state: AdminActivityState): Promise<{
  rows: AuditLogEntry[];
  total: number;
  vendorName?: string | null;
} | null> {
  const asked = state.vendor ?? null;
  if (asked !== null && !isUuid(asked)) {
    return { rows: [], total: 0, vendorName: null };
  }
  try {
    const service = await createServiceClient();
    const vendor = asked?.toLowerCase();
    const named = vendor
      ? {
          vendorName:
            (await vendorNames(service, [vendor])).get(vendor) ?? null,
        }
      : undefined;
    const { fromInclusive, toExclusive } = adminActivityRange(state);
    // The page and the past-the-end count must apply the same filters.
    const matching = (options: { count: "exact"; head?: boolean }) => {
      let query = service.from("admin_audit").select(COLUMNS, options);
      // Vendor-targeted rows name the vendor in `target_id`. Order rows name the
      // order, but only the vendor who owns it writes them, so `admin_id` finds
      // those without reading the vendor's orders.
      if (vendor) {
        query = query.or(
          `target_id.eq.${vendor},and(admin_id.eq.${vendor},action.in.(${VENDOR_WRITTEN}))`,
        );
      }
      if (state.action) query = query.eq("action", state.action);
      if (fromInclusive) query = query.gte("created_at", fromInclusive);
      if (toExclusive) query = query.lt("created_at", toExclusive);
      return query;
    };
    const start = (state.page - 1) * ADMIN_PAGE_SIZE;
    const { data, count, error } = await matching({ count: "exact" })
      .order("created_at", { ascending: false })
      // Settles equal timestamps, so no row repeats or goes missing across pages.
      .order("id", { ascending: false })
      .range(start, start + ADMIN_PAGE_SIZE - 1);
    // PostgREST rejects an offset past the last row without a count.
    if (error?.code === "PGRST103") {
      const past = await matching({ count: "exact", head: true });
      if (past.error) throw new Error(past.error.message);
      return { rows: [], total: past.count ?? 0, ...named };
    }
    if (error) throw new Error(error.message);
    const rows = await toEntries(service, data);
    return { rows, total: count ?? 0, ...named };
  } catch (err) {
    console.error("admin activity read failed", err);
    return null;
  }
}
