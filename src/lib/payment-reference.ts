import type { createServiceClient } from "@/lib/supabase/server";
import { resolveOrderDisplay } from "@/lib/order-display";

const MONTHS = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

// paykit's payment_reference limit (EMVCo bill reference, tag 62/01).
const REFERENCE_MAX = 25;
const REFERENCE_PATTERN = /^[A-Z0-9-]{1,25}$/;

const SGT_DAY_MONTH = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore",
  day: "numeric",
  month: "numeric",
});

/** Day of month (1-31) and month (1-12) of an instant on the Singapore calendar. */
export function sgtDayMonth(
  iso: string,
): { day: number; month: number } | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const parts = Object.fromEntries(
    SGT_DAY_MONTH.formatToParts(new Date(ms)).map((p) => [p.type, p.value]),
  );
  const day = Number(parts.day);
  const month = Number(parts.month);
  return day >= 1 && month >= 1 ? { day, month } : null;
}

/**
 * The bank bill reference for a PayNow QR: the number the vendor and customer
 * see plus the SGT day, e.g. `007-18DEC`. The date keeps a number that
 * restarts daily distinguishable on a bank statement. Returns null when no
 * valid reference can be built, so the checkout then goes out without one.
 */
export function buildPaymentReference(
  shownNumber: string | null | undefined,
  createdAt: string,
): string | null {
  const number = (shownNumber ?? "").toUpperCase().replaceAll(/[^A-Z0-9]/g, "");
  const dm = sgtDayMonth(createdAt);
  if (!number || !dm) return null;
  const date = `${String(dm.day).padStart(2, "0")}${MONTHS[dm.month - 1]}`;
  const reference = `${number}-${date}`;
  return reference.length <= REFERENCE_MAX && REFERENCE_PATTERN.test(reference)
    ? reference
    : null;
}

/**
 * Reference for an order at checkout time. The shown number is resolved the
 * way the board and status page do (daily-reset rank or raw number); an order
 * without a number yet (payment-first, numbered on payment) uses its pay code.
 */
export async function paymentReferenceForOrder(
  supabase: Awaited<ReturnType<typeof createServiceClient>>,
  boothId: string,
  vendorId: string,
  order: {
    orderNumber: string | null;
    payCode?: string | null;
    createdAt: string;
  },
): Promise<string | null> {
  if (!order.orderNumber)
    return isPayCode(order.payCode)
      ? buildPaymentReference(order.payCode, order.createdAt)
      : null;
  const shown = await resolveOrderDisplay(supabase, boothId, vendorId, {
    orderNumber: order.orderNumber,
    createdAt: order.createdAt,
  });
  return buildPaymentReference(shown, order.createdAt);
}

// Letters only, without I and O, so a pay code is never read as an order
// number or confused with 1 and 0 in a bank app. Must match place_order (0151).
export const PAY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export const PAY_CODE_LENGTH = 4;

export function isPayCode(value: string | null | undefined): value is string {
  return (
    typeof value === "string" &&
    value.length === PAY_CODE_LENGTH &&
    [...value].every((c) => PAY_CODE_ALPHABET.includes(c))
  );
}

export type ReferenceQuery = { number: string; day: number; month: number };

// The separator is required: without it "18dec" would read as number 1, day 8.
const REFERENCE_QUERY = /^#?\s*([a-z0-9]+)(?:\s*-\s*|\s+)(\d{1,2})([a-z]{3})$/i;

/** Reads "007-18DEC", "#007 18dec" or "7-18dec" as a number plus day and month. */
export function parseReferenceQuery(query: string): ReferenceQuery | null {
  const m = REFERENCE_QUERY.exec(query.trim());
  if (!m) return null;
  const month = MONTHS.indexOf(m[3].toUpperCase() as (typeof MONTHS)[number]);
  const day = Number(m[2]);
  if (month < 0 || day < 1 || day > 31) return null;
  return { number: m[1].toUpperCase(), day, month: month + 1 };
}

function sameNumber(a: string, b: string): boolean {
  const bare = (s: string) => s.toUpperCase().replaceAll(/[^A-Z0-9]/g, "");
  const x = bare(a);
  const y = bare(b);
  if (!x || !y) return false;
  if (/^\d+$/.test(x) && /^\d+$/.test(y)) return Number(x) === Number(y);
  return x === y;
}

/**
 * True when the order's shown number or pay code and its SGT created date
 * match the reference.
 */
export function matchesReference(
  ref: ReferenceQuery,
  shownNumber: string | null,
  createdAt: string,
  payCode: string | null = null,
): boolean {
  const dm = sgtDayMonth(createdAt);
  return (
    dm !== null &&
    dm.day === ref.day &&
    dm.month === ref.month &&
    (sameNumber(ref.number, shownNumber ?? "") ||
      (payCode !== null && ref.number.toUpperCase() === payCode))
  );
}
