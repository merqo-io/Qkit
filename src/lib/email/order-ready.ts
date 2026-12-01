import { createServiceClient } from "@/lib/supabase/server";
import { resolveOrderDisplay } from "@/lib/order-display";
import { emailConfigured, sendEmail } from "./resend";

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Booth names are vendor-controlled, so they never reach the HTML raw. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

export function buildOrderReadyEmail(input: {
  boothName: string;
  orderNumber: string;
  link: string | null;
}): { subject: string; text: string; html: string } {
  const { boothName, orderNumber, link } = input;
  const subject = `Order #${orderNumber} is ready`;
  const headline = `Your order is ready, please collect it from ${boothName}.`;
  const text = [
    headline,
    `Order #${orderNumber}`,
    ...(link ? [`View your order: ${link}`] : []),
    "We used your email only for this notice and have deleted it.",
  ].join("\n\n");
  const html = [
    `<p>Your order is ready, please collect it from <strong>${escapeHtml(boothName)}</strong>.</p>`,
    `<p>Order #${escapeHtml(orderNumber)}</p>`,
    ...(link
      ? [`<p><a href="${escapeHtml(link)}">View your order</a></p>`]
      : []),
    "<p>We used your email only for this notice and have deleted it.</p>",
  ].join("");
  return { subject, text, html };
}

/**
 * Emails the customer once when their order turns ready, if they opted in at
 * checkout. Never throws, so Mark Ready never depends on it. The row is
 * claimed by deleting it before the send: a repeat Ready (an undo then
 * another tap) cannot send twice, and the address is gone either way, as the
 * checkout notice promises. A failed send is therefore not retried.
 */
export async function sendOrderReadyEmail(orderId: string): Promise<void> {
  if (!emailConfigured()) return;
  try {
    const supabase = await createServiceClient();
    const { data: claimed, error } = await supabase
      .from("order_ready_emails")
      .delete()
      .eq("order_id", orderId)
      .select("email, link_url");
    if (error) {
      console.error("sendOrderReadyEmail: claim failed", error.message);
      return;
    }
    const row = claimed?.[0];
    if (!row) return;

    const { data: order } = await supabase
      .from("orders")
      .select("booth_id, order_number, created_at")
      .eq("id", orderId)
      .maybeSingle();
    if (!order?.order_number) return;
    const { data: booth } = await supabase
      .from("booths")
      .select("name, vendor_id")
      .eq("id", order.booth_id)
      .maybeSingle();
    if (!booth) return;

    const orderNumber = await resolveOrderDisplay(
      supabase,
      order.booth_id,
      booth.vendor_id,
      { orderNumber: order.order_number, createdAt: order.created_at },
    );
    const content = buildOrderReadyEmail({
      boothName: booth.name,
      orderNumber,
      link: row.link_url,
    });
    await sendEmail({ to: row.email, ...content });
  } catch (err) {
    console.error(
      "sendOrderReadyEmail failed",
      err instanceof Error ? err.message : err,
    );
  }
}
