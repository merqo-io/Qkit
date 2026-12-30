import { z } from "zod";

type ConnectToken = { token: string; deep_link: string };
const connectTokenSchema = z.object({
  token: z.string(),
  deep_link: z.string(),
});

const notifyResultSchema = z.object({
  ok: z.boolean().optional(),
  sent: z.boolean().optional(),
  // Older merqo builds do not report delivery; absent means unknown.
  delivered: z
    .boolean()
    .nullish()
    .transform((v) => v ?? null),
});
export type NotifyCustomerResult = {
  sent: boolean;
  delivered: boolean | null;
};

// Read lazily (not at module scope) so tests can set/override these per-case
// via process.env rather than baking a stale value in at import time.
function merqoBaseUrl(): string {
  return process.env.MERQO_BASE_URL ?? "https://www.merqo.io";
}
function merqoCustomerSecret(): string {
  return process.env.MERQO_CUSTOMER_SECRET ?? "";
}

/** Bearer header for merqo calls; empty when the secret is unset so callers
 *  that can degrade (the plan page) still work. */
export function merqoAuthHeaders(): Record<string, string> {
  const secret = merqoCustomerSecret();
  return secret ? { Authorization: `Bearer ${secret}` } : {};
}

type MerqoFetchResult = { res: Response } | { res: null; error: unknown };

/** Shared bearer-authenticated POST to a merqo `/api/merqo/*` endpoint —
 *  every caller below builds its own success/failure handling on top, since
 *  they disagree on whether a failure should log (notifyCustomer/notifyVendor)
 *  or fail silently to null (mintCustomerConnectToken). */
export async function merqoFetch(
  path: string,
  body: Record<string, unknown>,
): Promise<MerqoFetchResult> {
  try {
    const res = await fetch(`${merqoBaseUrl()}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${merqoCustomerSecret()}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });
    return { res };
  } catch (error) {
    return { res: null, error };
  }
}

/**
 * Mints a short-lived Telegram connect-link token for one customer-facing
 * event via merqo's `POST /api/merqo/customer-connect-token`. Fails closed
 * (returns `null`) on any non-2xx response, timeout, network error, or
 * unexpected body shape — a merqo outage must never break the caller's own
 * render/flow.
 */
export async function mintCustomerConnectToken(
  vendorId: string,
  kitSlug: string,
  notifyRef: string,
): Promise<ConnectToken | null> {
  const result = await merqoFetch("/api/merqo/customer-connect-token", {
    vendor_id: vendorId,
    kit_slug: kitSlug,
    notify_ref: notifyRef,
  });
  if (!result.res || !result.res.ok) return null;
  try {
    const parsed = connectTokenSchema.safeParse(await result.res.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const connectStatusSchema = z.object({ connected: z.boolean() });

/**
 * Whether the customer has connected Telegram for this order, via merqo's
 * `POST /api/merqo/customer-connect-status`. `null` on any failure so the UI
 * can fall back to the plain connect row.
 */
export async function getCustomerConnectStatus(
  vendorId: string,
  notifyRef: string,
): Promise<boolean | null> {
  const result = await merqoFetch("/api/merqo/customer-connect-status", {
    vendor_id: vendorId,
    notify_ref: notifyRef,
  });
  if (!result.res || !result.res.ok) return null;
  try {
    const parsed = connectStatusSchema.safeParse(await result.res.json());
    return parsed.success ? parsed.data.connected : null;
  } catch {
    return null;
  }
}

/**
 * Notifies a customer via merqo's `POST /api/merqo/notify-customer`
 * (`notify_ref` mode). Never throws: a non-2xx response, network error or
 * unexpected body is logged and returns `null`, so callers never have their
 * own result changed by this.
 */
export async function notifyCustomer(
  vendorId: string,
  notifyRef: string,
  message: string,
  button?: { text: string; url: string },
): Promise<NotifyCustomerResult | null> {
  const result = await merqoFetch("/api/merqo/notify-customer", {
    vendor_id: vendorId,
    notify_ref: notifyRef,
    message,
    ...(button ? { button } : {}),
  });
  if (!result.res) {
    console.error("notifyCustomer failed", result.error);
    return null;
  }
  if (!result.res.ok) {
    console.error("notifyCustomer: non-2xx response", result.res.status);
    return null;
  }
  try {
    const parsed = notifyResultSchema.safeParse(await result.res.json());
    if (!parsed.success) return null;
    return {
      sent: parsed.data.sent === true,
      delivered: parsed.data.delivered,
    };
  } catch {
    return null;
  }
}

export type VendorNotifyResult = "sent" | "not_connected" | "failed";

/**
 * Fire-and-forget: notifies a vendor via merqo's shared bot
 * (`POST /api/merqo/notify-vendor`) — the Phase A2 replacement for a kit's
 * own per-kit vendor-alert bot. Never throws, same rule as `notifyCustomer`.
 * Only "sent" may be counted as sent: it means merqo took the message, not
 * that it arrived. "not_connected" is merqo's 200 with `sent: false` (no
 * Telegram link); "failed" is a failed call or an unreadable answer.
 */
export async function notifyVendor(
  vendorId: string,
  message: string,
): Promise<VendorNotifyResult> {
  const result = await merqoFetch("/api/merqo/notify-vendor", {
    vendor_id: vendorId,
    message,
  });
  if (!result.res) {
    console.error("notifyVendor failed", result.error);
    return "failed";
  }
  if (!result.res.ok) {
    console.error("notifyVendor: non-2xx response", result.res.status);
    return "failed";
  }
  try {
    const parsed = notifyResultSchema.safeParse(await result.res.json());
    if (!parsed.success) return "failed";
    return parsed.data.sent === false ? "not_connected" : "sent";
  } catch {
    return "failed";
  }
}
