// Thin server-only HTTP client for paykit's `/api/v1/*` checkout API — the
// Merqo family's shared payment engine (see paykit/AGENTS.md). Every function
// here is called from a Server Action, Route Handler, or Server Component
// only; never import this from a client component. Modeled on merqo's
// `fetchKitJson`/`postKitAction` (src/lib/kit-action-request.ts) — same
// never-throw, discriminated-result shape — but qkit has no prior "call
// another kit" module of its own to match instead.

import { z } from "zod";

// Fixed per paykit's kit_api_keys registration for this app — not an env var,
// since it identifies WHICH kit is calling, not a secret.
const KIT_SLUG = "qkit";

export type PaykitResult<T> =
  { ok: true; data: T } | { ok: false; status: number | null; error: string };

export type VendorConfigFull = {
  hasConfig: boolean;
  displayName: string | null;
  kind: "paynow" | "pointer" | null;
  payeeName: string | null;
  uen: string | null;
  mobile: string | null;
  label: string | null;
  url: string | null;
  qrImageUrl: string | null;
};

const vendorConfigFullResponseSchema = z.object({
  has_config: z.boolean(),
  display_name: z.string().nullable(),
  kind: z.enum(["paynow", "pointer"]).nullable(),
  payee_name: z.string().nullable(),
  uen: z.string().nullable(),
  mobile: z.string().nullable(),
  label: z.string().nullable(),
  url: z.string().nullable(),
  qr_image_url: z.string().nullable(),
});

/** `payUrl` is paykit's own pay page, non-null only when the checkout was
 *  created with a `returnUrl`. */
export type CheckoutView = {
  transactionId: string;
  status: "pending" | "claimed" | "confirmed";
  payUrl: string | null;
};

const checkoutResponseSchema = z.object({
  transaction_id: z.string(),
  status: z.enum(["pending", "claimed", "confirmed"]),
  pay_url: z.string().url().optional(),
});

export type TransactionStatus = {
  transactionId: string;
  status: "pending" | "claimed" | "confirmed";
  amountCents: number;
  orderRef: string;
  claimedAt: string | null;
  confirmedAt: string | null;
};

const transactionStatusResponseSchema = z.object({
  transaction_id: z.string(),
  status: z.enum(["pending", "claimed", "confirmed"]),
  amount_cents: z.number(),
  order_ref: z.string(),
  claimed_at: z.string().nullable(),
  confirmed_at: z.string().nullable(),
});

const checkoutLookupResponseSchema = transactionStatusResponseSchema.extend({
  vendor_id: z.string().min(1),
});

export type CheckoutLookup = TransactionStatus & { vendorId: string };

export type BookingStatus = {
  bookingId: string;
  status: "pending_deposit" | "deposit_paid" | "fully_paid" | "cancelled";
  eventDate: string;
  depositAmountCents: number;
  balanceAmountCents: number;
  totalAmountCents: number;
  depositConfirmed: boolean;
  balanceConfirmed: boolean;
};

const bookingStatusResponseSchema = z.object({
  booking_id: z.string(),
  status: z.enum([
    "pending_deposit",
    "deposit_paid",
    "fully_paid",
    "cancelled",
  ]),
  event_date: z.string(),
  deposit_amount_cents: z.number(),
  balance_amount_cents: z.number(),
  total_amount_cents: z.number(),
  deposit_confirmed: z.boolean(),
  balance_confirmed: z.boolean(),
});

const errorBodySchema = z.object({ error: z.string() });

/**
 * Shared fetch: bearer-authenticates as `qkit`, validates the response body
 * against `schema`, and never throws — every failure mode (missing secret,
 * network error, timeout, non-2xx, malformed/unexpected body) collapses to a
 * `{ok:false, status, error}` result so each call site decides its own
 * degrade-vs-fail behavior instead of repeating try/catch scaffolding.
 *
 * Read the secret at request time so missing configuration fails only the
 * affected payment operation, never module loading or the build.
 */
async function paykitRequest<T>(
  path: string,
  schema: {
    safeParse(data: unknown): { success: true; data: T } | { success: false };
  },
  init: RequestInit = {},
  timeoutMs = 5000,
): Promise<PaykitResult<T>> {
  const secret = process.env.PAYKIT_KIT_SECRET;
  if (!secret)
    return {
      ok: false,
      status: null,
      error: "Payments are not configured yet.",
    };
  // Not a secret (it's the public checkout host), but read here rather than
  // as a module constant for the same reason as the secret above — and so a
  // test can stub it per-case instead of it being frozen at first import.
  const paykitUrl =
    process.env.NEXT_PUBLIC_PAYKIT_URL ?? "https://paykit.merqo.io";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(new URL(path, paykitUrl), {
      ...init,
      cache: "no-store",
      signal: controller.signal,
      headers: {
        ...init.headers,
        Authorization: `Bearer ${KIT_SLUG}:${secret}`,
        "Content-Type": "application/json",
      },
    });

    let body: unknown;
    try {
      body = await res.json();
    } catch {
      return {
        ok: false,
        status: res.status,
        error: "PayKit returned an invalid response",
      };
    }

    if (!res.ok) {
      const parsedError = errorBodySchema.safeParse(body);
      return {
        ok: false,
        status: res.status,
        error: parsedError.success
          ? parsedError.data.error
          : `paykit request failed (${res.status})`,
      };
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success)
      return {
        ok: false,
        status: res.status,
        error: "PayKit returned an unexpected response",
      };
    return { ok: true, data: parsed.data };
  } catch (err) {
    return {
      ok: false,
      status: null,
      error: err instanceof Error ? err.message : "Could not reach PayKit",
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Read a vendor's payment config as paykit holds it. The config is entered
 *  in paykit and is vendor-wide; qkit only reads it, to name what is on file
 *  in the booth form (`vendorPaymentSetup`) and to learn the kind a booth's
 *  marker should carry (`saveBooth`). `ok:false` (paykit unreachable, or no
 *  `PAYKIT_KIT_SECRET` in this environment) means paykit did not say, which
 *  is not the same as `hasConfig:false`. */
export async function getVendorConfig(
  vendorId: string,
): Promise<PaykitResult<VendorConfigFull>> {
  const result = await paykitRequest(
    `/api/v1/vendors/${encodeURIComponent(vendorId)}/config`,
    vendorConfigFullResponseSchema,
    { method: "GET" },
  );
  if (!result.ok) return result;
  return {
    ok: true,
    data: {
      hasConfig: result.data.has_config,
      displayName: result.data.display_name,
      kind: result.data.kind,
      payeeName: result.data.payee_name,
      uen: result.data.uen,
      mobile: result.data.mobile,
      label: result.data.label,
      url: result.data.url,
      qrImageUrl: result.data.qr_image_url,
    },
  };
}

/** Read-only status for one paykit booking — powers the "booking status"
 *  section on an event-mode booth's dashboard (see `[boothId]/page.tsx`).
 *  The vendor pastes their own `paykit_booking_id` into the booth (they
 *  created the booking in paykit's own dashboard); this never looks a
 *  booking up by name/phone/date. Degrades the same way every other call
 *  here does (`ok:false`) — the caller shows nothing rather than an error,
 *  never blocking the rest of the dashboard. */
export async function getBookingStatus(
  bookingId: string,
): Promise<PaykitResult<BookingStatus>> {
  const result = await paykitRequest(
    `/api/v1/bookings/${encodeURIComponent(bookingId)}`,
    bookingStatusResponseSchema,
    { method: "GET" },
  );
  if (!result.ok) return result;
  const d = result.data;
  return {
    ok: true,
    data: {
      bookingId: d.booking_id,
      status: d.status,
      eventDate: d.event_date,
      depositAmountCents: d.deposit_amount_cents,
      balanceAmountCents: d.balance_amount_cents,
      totalAmountCents: d.total_amount_cents,
      depositConfirmed: d.deposit_confirmed,
      balanceConfirmed: d.balance_confirmed,
    },
  };
}

/** Create (or, idempotently, re-fetch) a checkout for one order. Safe to call
 *  repeatedly for the same `orderRef` — paykit dedupes on (kit_slug,
 *  order_ref) and returns the transaction it already created. 422 (no vendor
 *  config, or an incomplete one) surfaces as a normal `ok:false` — callers
 *  treat that as "no payment expected", not a hard error.
 *
 *  With `returnUrl` (an address on qkit's origin registered in paykit) the
 *  answer carries a `payUrl`: paykit's own page, where the customer pays and
 *  from which paykit sends them back to `returnUrl`. `title` is the one line
 *  that page shows above the amount. Each such call gives the order a fresh
 *  pay link and retires the previous one.
 *
 *  `expiresAt` is when qkit gives up on the order (`paymentDeadline` in
 *  `@/lib/orders`). Required so no caller forgets it; paykit keeps the first
 *  value it stored for an order and ignores it on a replay.
 *
 *  `paymentReference` is the readable bill reference a PayNow QR carries
 *  (`^[A-Z0-9-]{1,25}$`, see `@/lib/payment-reference`); omitted, paykit
 *  falls back to its own default. */
export async function createCheckout(args: {
  vendorId: string;
  amountCents: number;
  orderRef: string;
  expiresAt: string | null;
  returnUrl?: string;
  title?: string;
  paymentReference?: string;
}): Promise<PaykitResult<CheckoutView>> {
  const result = await paykitRequest(
    "/api/v1/checkout",
    checkoutResponseSchema,
    {
      method: "POST",
      body: JSON.stringify({
        vendor_id: args.vendorId,
        amount_cents: args.amountCents,
        order_ref: args.orderRef,
        expires_at: args.expiresAt,
        ...(args.returnUrl === undefined
          ? {}
          : { return_url: args.returnUrl, title: args.title }),
        ...(args.paymentReference === undefined
          ? {}
          : { payment_reference: args.paymentReference }),
      }),
    },
  );
  if (!result.ok) return result;
  return {
    ok: true,
    data: {
      transactionId: result.data.transaction_id,
      status: result.data.status,
      payUrl: result.data.pay_url ?? null,
    },
  };
}

function toTransactionStatus(
  d: z.infer<typeof transactionStatusResponseSchema>,
): TransactionStatus {
  return {
    transactionId: d.transaction_id,
    status: d.status,
    amountCents: d.amount_cents,
    orderRef: d.order_ref,
    claimedAt: d.claimed_at,
    confirmedAt: d.confirmed_at,
  };
}

/** Customer "Tapped by mistake? Undo" tap — reverts a `claimed` transaction
 *  back to `pending`. Idempotent on paykit's side (already `pending` is a
 *  no-op success) and never reverts a `confirmed` transaction — the response
 *  just echoes `status:"confirmed"` unchanged so the caller can detect
 *  "too late" and surface that to the customer. */
export async function unclaimCheckout(
  transactionId: string,
): Promise<PaykitResult<TransactionStatus>> {
  const result = await paykitRequest(
    `/api/v1/checkout/${encodeURIComponent(transactionId)}/unclaim`,
    transactionStatusResponseSchema,
    { method: "POST" },
  );
  return result.ok
    ? { ok: true, data: toTransactionStatus(result.data) }
    : result;
}

/** Find the transaction paykit already holds for one of qkit's orders,
 *  without creating one. qkit stores no transaction id, so this is how an
 *  action reaches it. Unlike `createCheckout`, it does not depend on the
 *  vendor's current payment config, so it still answers after the vendor
 *  edits their payment details. The result carries the vendor that owns the
 *  transaction. A 404 means paykit has no transaction for the order; a 405
 *  means that paykit deployment has no lookup route. */
export async function getCheckoutByOrderRef(
  orderRef: string,
  timeoutMs?: number,
): Promise<PaykitResult<CheckoutLookup>> {
  const result = await paykitRequest(
    `/api/v1/checkout?order_ref=${encodeURIComponent(orderRef)}`,
    checkoutLookupResponseSchema,
    { method: "GET" },
    timeoutMs,
  );
  return result.ok
    ? {
        ok: true,
        data: {
          ...toTransactionStatus(result.data),
          vendorId: result.data.vendor_id,
        },
      }
    : result;
}

export type PaymentEvidence = {
  /** Signed for 300 s. */
  proofUrl: string | null;
  amountMatch: boolean | null;
  /** PayKit's own words for why accepting deserves a second look, or null. */
  acceptWarning: string | null;
};

// `accept_warning` is required, not optional: an answer without it must fail
// rather than read as "no warning".
const evidenceResponseSchema = z.object({
  proof_url: z.string().url().nullable(),
  signals: z.object({ amount_match: z.boolean().nullable() }),
  accept_warning: z.string().nullable(),
});

/** What the vendor needs to judge a payment: the customer's screenshot and
 *  what PayKit says about it. The duplicate signal is not read here, as
 *  PayKit words its own warning. */
export async function getCheckoutEvidence(
  transactionId: string,
): Promise<PaykitResult<PaymentEvidence>> {
  const result = await paykitRequest(
    `/api/v1/checkout/${encodeURIComponent(transactionId)}/evidence`,
    evidenceResponseSchema,
    { method: "GET" },
  );
  return result.ok
    ? {
        ok: true,
        data: {
          proofUrl: result.data.proof_url,
          amountMatch: result.data.signals.amount_match,
          acceptWarning: result.data.accept_warning,
        },
      }
    : result;
}

export type VendorDecision = "confirm" | "decline";

// A decision makes PayKit write and call back, and giving up early would leave
// the vendor not knowing whether it took.
const DECISION_TIMEOUT_MS = 10_000;

/** The vendor's accept or decline. Not `unclaimCheckout` for a decline: PayKit
 *  reads that as the customer's own Undo and would not tell the customer the
 *  booth declined. 409 when the payment can no longer move there. */
export async function sendVendorDecision(
  transactionId: string,
  vendorId: string,
  decision: VendorDecision,
): Promise<PaykitResult<TransactionStatus>> {
  const result = await paykitRequest(
    `/api/v1/checkout/${encodeURIComponent(transactionId)}/vendor-decision`,
    transactionStatusResponseSchema,
    {
      method: "POST",
      body: JSON.stringify({ vendor_id: vendorId, decision }),
    },
    DECISION_TIMEOUT_MS,
  );
  return result.ok
    ? { ok: true, data: toTransactionStatus(result.data) }
    : result;
}
