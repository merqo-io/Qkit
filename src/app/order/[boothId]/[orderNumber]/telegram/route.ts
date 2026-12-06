import { NextResponse } from "next/server";
import { headers } from "next/headers";
// eslint-disable-next-line no-restricted-imports -- anonymous customer flow; the order token is the credential
import { createServiceClient } from "@/lib/supabase/server";
import { rateLimitStrict, clientIp } from "@/lib/rate-limit";
import { parseOrderRef } from "@/lib/schemas";
import { isTerminal } from "@/lib/orders";
import { mintCustomerConnectToken } from "@/lib/merqo/customer-notify";

export const dynamic = "force-dynamic";

const TELEGRAM_ORIGIN = "https://t.me";

function isTelegramLink(value: string): boolean {
  try {
    return new URL(value).origin === TELEGRAM_ORIGIN;
  } catch {
    return false;
  }
}

function redirectTo(target: string | URL): NextResponse {
  const response = NextResponse.redirect(target, 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/**
 * Opens the Telegram bot with a connect token minted on this tap. Merqo link
 * tokens expire after 30 minutes and its bot ignores an expired one without
 * replying, so a token minted when the page rendered fails for a customer who
 * taps later. Every failure lands back on the status page, never an error page
 * and never a hint of which check failed.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ boothId: string; orderNumber: string }> },
): Promise<NextResponse> {
  const { boothId, orderNumber } = await params;
  const token = new URL(request.url).searchParams.get("t") ?? "";
  const valid = parseOrderRef(boothId, orderNumber, token).ok;
  const back = () =>
    redirectTo(
      new URL(
        valid
          ? `/order/${encodeURIComponent(boothId)}/${encodeURIComponent(orderNumber)}?t=${encodeURIComponent(token)}`
          : "/",
        request.url,
      ),
    );

  if (!valid) return back();
  const ip = clientIp(await headers());
  if (!(await rateLimitStrict(`tg-connect:${token}`, 20, 60))) return back();
  if (!(await rateLimitStrict(`tg-connect-ip:${ip}`, 60, 60))) return back();

  const supabase = await createServiceClient();
  const { data: order } = await supabase
    .from("orders")
    .select("id, status")
    .eq("booth_id", boothId)
    .eq("order_number", orderNumber)
    .eq("access_token", token)
    .maybeSingle();
  if (!order) return back();
  if (isTerminal(order.status) || order.status === "ready") return back();

  const { data: booth } = await supabase
    .from("booths")
    .select("vendor_id")
    .eq("id", boothId)
    .maybeSingle();
  if (!booth?.vendor_id) return back();

  const connect = await mintCustomerConnectToken(
    booth.vendor_id,
    "QKit",
    `qkit:${order.id}`,
  );
  if (!connect?.deep_link || !isTelegramLink(connect.deep_link)) return back();
  return redirectTo(connect.deep_link);
}
