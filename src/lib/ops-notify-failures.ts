import { after } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { recordOpsEvent, type ServiceClient } from "@/lib/ops-events";
import { rateLimit } from "@/lib/rate-limit";

export type NotifyChannel =
  | "telegram_vendor"
  | "telegram_customer"
  | "push"
  | "print";

/** What the failed message was about. Ids only: the row carries no personal data. */
export type NotifyFailure = {
  orderId?: string;
  boothId?: string;
  vendorId?: string;
};

// A broken channel fails on every order; one row an hour says so without
// burying the rest of the events feed.
const WINDOW_SECONDS = 3600;

async function boothForOrder(supabase: ServiceClient, orderId: string) {
  const { data } = await supabase
    .from("orders")
    .select("booth_id")
    .eq("id", orderId)
    .maybeSingle();
  return data?.booth_id;
}

async function vendorForBooth(supabase: ServiceClient, boothId: string) {
  const { data } = await supabase
    .from("booths")
    .select("vendor_id")
    .eq("id", boothId)
    .maybeSingle();
  return data?.vendor_id;
}

async function writeFailure(
  channel: NotifyChannel,
  { orderId, boothId, vendorId }: NotifyFailure,
): Promise<void> {
  try {
    const supabase = await createServiceClient();
    const booth =
      boothId ?? (orderId ? await boothForOrder(supabase, orderId) : undefined);
    if (!booth) return;
    const vendor = vendorId ?? (await vendorForBooth(supabase, booth));
    if (!vendor) return;
    if (
      !(await rateLimit(`notify_fail:${channel}:${booth}`, 1, WINDOW_SECONDS))
    )
      return;
    await recordOpsEvent(supabase, {
      vendorId: vendor,
      kind: "action_error",
      ref: orderId ?? booth,
      code: `notify_${channel}`,
    });
  } catch (err) {
    console.error(
      "recordNotifyFailure failed",
      err instanceof Error ? err.name : "unknown",
    );
  }
}

/**
 * Puts a failed Telegram message, push or print job in the admin events feed,
 * at most once per booth, channel and hour. Written after the response where
 * there is one, so nobody waits for it. Never throws.
 */
export async function recordNotifyFailure(
  channel: NotifyChannel,
  failure: NotifyFailure,
): Promise<void> {
  try {
    after(() => writeFailure(channel, failure));
  } catch {
    // Outside a request there is no response to run after.
    await writeFailure(channel, failure);
  }
}
