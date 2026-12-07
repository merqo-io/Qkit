import { PAYKIT_FALLBACK_URL } from "./setup-url";

const KIT = "qkit";

function paykitBase(): string {
  return process.env.NEXT_PUBLIC_PAYKIT_URL ?? PAYKIT_FALLBACK_URL;
}

/** paykit's confirm screen for one qkit order, found by its order reference. */
export function paykitConfirmUrl(
  orderId: string,
  returnTo: string | null,
  base: string = paykitBase(),
): string {
  const url = new URL("/dashboard/confirm", base);
  url.searchParams.set("kit", KIT);
  url.searchParams.set("order_ref", orderId);
  if (returnTo) url.searchParams.set("return_to", returnTo);
  return url.href;
}

/** paykit's counter view of one transaction: the QR a walk-up customer scans. */
export function paykitCounterUrl(
  transactionId: string,
  returnTo: string | null,
  base: string = paykitBase(),
): string {
  const url = new URL(
    `/dashboard/counter/${encodeURIComponent(transactionId)}`,
    base,
  );
  if (returnTo) url.searchParams.set("return_to", returnTo);
  return url.href;
}
