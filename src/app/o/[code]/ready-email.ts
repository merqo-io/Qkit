import "server-only";
// eslint-disable-next-line no-restricted-imports -- order_ready_emails is service-role only (migration 0131)
import { createServiceClient } from "@/lib/supabase/server";
import { requestOrigin } from "@/lib/request-origin";
import { readyEmailFor } from "@/lib/schemas";

/**
 * Saves the checkout's "email me when ready" address, only when the box was
 * ticked and the address is valid. Best-effort and never throws: a placed
 * order must not fail because the optional email could not be stored. The
 * order is found by its access token, which place_order just issued, and only while it is unfinished so a replay cannot attach an address to a finished order.
 */
export async function storeReadyEmail(
  input: { customerEmail?: string; emailOptIn?: boolean },
  placed: { boothId: string; orderNumber: string | null; accessToken: string },
): Promise<void> {
  const email = readyEmailFor(input);
  if (!email) return;
  try {
    const supabase = await createServiceClient();
    const { data: order } = await supabase
      .from("orders")
      .select("id")
      .eq("booth_id", placed.boothId)
      .eq("access_token", placed.accessToken)
      .in("status", ["pending", "confirmed", "preparing"])
      .maybeSingle();
    if (!order) return;

    const origin = await requestOrigin();
    const linkUrl =
      origin && placed.orderNumber
        ? `${origin}/order/${placed.boothId}/${placed.orderNumber}?t=${placed.accessToken}`
        : null;
    const { error } = await supabase
      .from("order_ready_emails")
      .insert({ order_id: order.id, email, link_url: linkUrl });
    // A replayed placeOrder hits the primary key; the first address stands.
    if (error && error.code !== "23505")
      console.error("storeReadyEmail failed", error.message);
  } catch (err) {
    console.error(
      "storeReadyEmail failed",
      err instanceof Error ? err.message : err,
    );
  }
}
