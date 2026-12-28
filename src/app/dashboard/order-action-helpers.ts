import { after } from "next/server";
// eslint-disable-next-line no-restricted-imports -- the tracking row is service-role write only (no vendor write policy)
import { createServerClient, createServiceClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/supabase/get-user";
import { boardSettingsSchema } from "@/lib/schemas";
import { notifyCustomer } from "@/lib/merqo/customer-notify";
import { resolveOrderDisplay } from "@/lib/order-display";
import { requestOrigin } from "@/lib/request-origin";
import { sendOrderReadyPush } from "@/lib/push/send";
import { recordOrderIncident } from "@/lib/ops-events";
import { recordNotifyFailure } from "@/lib/ops-notify-failures";
import { fail, type ActionResult } from "@/lib/action-result";
import type { OrderStatus } from "@/lib/types";

// Vendor order-board mutations behind a validated server boundary. Authorization
// is enforced in Postgres: getUser() gates signed-in, and RLS
// (orders_vendor_update USING + WITH CHECK) scopes writes to the vendor's own
// booths — the server client runs as the AUTHENTICATED role, never service-role.
// The 0032 freeze trigger blocks any attempt to change financial/identity
// columns, so these actions only ever touch the state-machine columns.
//
// Every actual order.status transition below is also recorded to
// qkit.order_status_events (migration 0078, append-only) via
// recordOrderStatusEvent, and a short qkit.admin_audit entry (migration 0006,
// reused for vendor-initiated actions too — see src/lib/audit.ts) is
// recorded for the vendor-facing actions worth being able to reconstruct or
// dispute later. Both are best-effort/non-blocking: a write failure there is
// only logged, never surfaced to the caller.

export type StatusResult = ActionResult<{ status: OrderStatus }>;

/** A generic failure the vendor cannot act on, logged to ops_events for Merqo support. */
export async function failWithIncident(
  action: string,
  orderId: string,
  error: string,
): Promise<{ success: false; error: string }> {
  await recordOrderIncident("action_error", orderId, action);
  return fail(error);
}

/** Load the current order (RLS-scoped to the caller's booths) for a gated vendor. */
export async function loadOwnOrder(orderId: string) {
  const user = await getUser();
  if (!user) return { supabase: null, order: null, userId: null } as const;

  const supabase = await createServerClient();
  const { data: order, error } = await supabase
    .from("orders")
    .select(
      "id, booth_id, order_number, status, payment_status, auto_completed, total_cents, created_at, access_token, is_test",
    )
    .eq("id", orderId)
    .maybeSingle();
  // A read error (not a missing row) is otherwise indistinguishable from
  // "not found" to the caller — log it so a DB hiccup is debuggable.
  if (error) console.error("loadOwnOrder failed", error.message);
  return { supabase, order, userId: user.id } as const;
}

/**
 * Vendor-side gate on the `ready`-transition customer Telegram ping — a
 * brand-preference switch, not a consent gate (the customer's own consent,
 * given once via merqo's connect flow, is untouched by this). Fails open:
 * an unparseable/missing board_settings row (every vendor whose row predates
 * this key, i.e. everyone at ship time) reads as "not explicitly disabled",
 * same default-true rationale as boardSettingsSchema's own `.default(true)`.
 * Only an explicit `customer_telegram_notify_enabled: false` suppresses it.
 */
async function customerNotifyEnabled(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  vendorId: string,
): Promise<boolean> {
  const { data: vendor } = await supabase
    .from("vendors")
    .select("board_settings")
    .eq("id", vendorId)
    .maybeSingle();
  const settings = boardSettingsSchema.safeParse(vendor?.board_settings);
  return !(
    settings.success && settings.data.customer_telegram_notify_enabled === false
  );
}

type ReadyOrder = {
  booth_id: string;
  order_number: string | null;
  access_token?: string | null;
  created_at?: string | null;
  is_test?: boolean;
};

export type ReadyMessage = {
  text: string;
  button?: { text: string; url: string };
};

/** The ready text plus a "Track order" button carrying the customer's own
 *  status link (`src=tg` marks a Telegram tap). The link rides a button, not
 *  the text, so the message stays short. No button without an origin or token. */
export function buildReadyMessage(
  origin: string | null,
  order: ReadyOrder | undefined,
  boothName?: string | null,
  displayNumber?: string | null,
): ReadyMessage {
  const orderNumber = order?.order_number;
  const head = orderNumber
    ? `✅ Order #${displayNumber || orderNumber} is ready!`
    : "✅ Your order is ready!";
  const name = boothName?.trim();
  const text = orderNumber && name ? `${head}\nCollect it at ${name}.` : head;
  if (!origin || !orderNumber || !order.access_token) return { text };
  return {
    text,
    button: {
      text: "Track order",
      url: `${origin}/order/${order.booth_id}/${orderNumber}?t=${order.access_token}&src=tg`,
    },
  };
}

/** The number the customer sees on the status page. The status link stays
 *  keyed by the raw order_number; any failure here degrades to the raw number. */
async function readDisplayNumber(
  order: ReadyOrder | undefined,
  vendorId: string,
): Promise<string | null> {
  if (!order?.order_number || !order.created_at) return null;
  try {
    return await resolveOrderDisplay(
      await createServiceClient(),
      order.booth_id,
      vendorId,
      { orderNumber: order.order_number, createdAt: order.created_at },
    );
  } catch (err) {
    console.error("advanceOrder: display number lookup failed", err);
    return null;
  }
}

async function readBoothName(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  boothId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from("booths")
    .select("name")
    .eq("id", boothId)
    .maybeSingle();
  return data?.name ?? null;
}

async function safeOrigin(): Promise<string | null> {
  try {
    return await requestOrigin();
  } catch {
    return null;
  }
}

/** Records the sent message for the Stats card; a failure only logs. */
async function recordReadyNotification(
  orderId: string,
  vendorId: string,
  boothId: string,
  delivered: boolean | null,
): Promise<void> {
  try {
    const service = await createServiceClient();
    const now = new Date().toISOString();
    const { error } = await service.from("order_ready_notifications").upsert(
      {
        order_id: orderId,
        vendor_id: vendorId,
        booth_id: boothId,
        sent_at: now,
        delivered_at: delivered === true ? now : null,
      },
      { onConflict: "order_id" },
    );
    if (error) console.error("recordReadyNotification failed", error.message);
  } catch (err) {
    console.error("recordReadyNotification failed", err);
  }
}

/**
 * The customer alerts for a fresh `ready`: web push and the Telegram ping.
 * Neither may change advanceOrder's result, so every failure stays in here.
 */
export async function notifyOrderReady(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  orderId: string,
  userId: string | null,
  order?: ReadyOrder,
): Promise<void> {
  if (order?.is_test) return;
  // Web push to a customer who asked for an alert, sent after the response so
  // Mark Ready (and "Mark all ready") is never slowed by the push services.
  // Not gated by the vendor's Telegram switch: the customer opted in from
  // their own browser, as with the page's own popup.
  try {
    after(async () => {
      // Ready alerts are tier-free: no plan check here.
      await Promise.allSettled([sendOrderReadyPush(orderId)]);
    });
  } catch (err) {
    console.error("advanceOrder: scheduling web push failed", err);
  }

  // Same fire-and-forget pattern as notifyVendorTelegram in
  // src/app/o/[code]/notify.ts: notifyCustomer already never throws on its
  // own, but this call site still wraps it so nothing here can ever change
  // advanceOrder's own returned result.
  if (!userId) return;
  try {
    if (!(await customerNotifyEnabled(supabase, userId))) return;
    const message = buildReadyMessage(
      await safeOrigin(),
      order,
      order ? await readBoothName(supabase, order.booth_id) : null,
      await readDisplayNumber(order, userId),
    );
    const result = await notifyCustomer(
      userId,
      `qkit:${orderId}`,
      message.text,
      message.button,
    );
    // Null is a failed call; a customer who never connected answers sent: false.
    if (!result)
      await recordNotifyFailure("telegram_customer", {
        orderId,
        boothId: order?.booth_id,
        vendorId: userId,
      });
    if (result?.sent && order)
      await recordReadyNotification(
        orderId,
        userId,
        order.booth_id,
        result.delivered,
      );
  } catch (err) {
    console.error("advanceOrder: notifyCustomer failed", err);
    await recordNotifyFailure("telegram_customer", {
      orderId,
      boothId: order?.booth_id,
      vendorId: userId,
    });
  }
}
