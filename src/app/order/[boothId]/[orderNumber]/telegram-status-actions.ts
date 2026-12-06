"use server";

// eslint-disable-next-line no-restricted-imports -- anonymous customer flow; the order token or booth id is the credential
import { createServiceClient } from "@/lib/supabase/server";
import { headers } from "next/headers";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { parseOrderRef } from "@/lib/schemas";
import { isTerminal } from "@/lib/orders";
import { getCustomerConnectStatus } from "@/lib/merqo/customer-notify";

/**
 * Whether the customer has connected Telegram for this order, for the alert
 * sheet to refresh once they return from the bot. The access token authorizes
 * it, as on every customer status action. `null` when unknown (bad ref, rate
 * limited, merqo down) and once the order is ready or over: merqo clears the
 * link when it sends the ready alert, so a later `false` must not be shown.
 */
export async function readTelegramConnected(
  boothId: string,
  orderNumber: string,
  token: string,
): Promise<boolean | null> {
  if (!parseOrderRef(boothId, orderNumber, token).ok) return null;
  const ip = clientIp(await headers());
  if (!(await rateLimit(`tg-status:${token}`, 30, 60))) return null;
  if (!(await rateLimit(`tg-status-ip:${ip}`, 60, 60))) return null;

  const supabase = await createServiceClient();
  const { data: order } = await supabase
    .from("orders")
    .select("id, status")
    .eq("booth_id", boothId)
    .eq("order_number", orderNumber)
    .eq("access_token", token)
    .maybeSingle();
  if (!order) return null;
  if (isTerminal(order.status) || order.status === "ready") return null;

  const { data: booth } = await supabase
    .from("booths")
    .select("vendor_id")
    .eq("id", boothId)
    .maybeSingle();
  if (!booth?.vendor_id) return null;
  return getCustomerConnectStatus(booth.vendor_id, `qkit:${order.id}`);
}
