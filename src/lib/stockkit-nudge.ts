import { after } from "next/server";

/**
 * Tells StockKit a vendor just completed an order, so it can apply the sale and
 * send low-stock alerts without waiting for its five-minute job. The sale
 * itself travels through merqo.kit_events, so a lost nudge only delays it:
 * nothing here may fail or slow the order action that calls it.
 */
export function nudgeStockkitSales(vendorId: string): void {
  const baseUrl = process.env.STOCKKIT_BASE_URL;
  const secret = process.env.STOCKKIT_SYNC_SECRET;
  if (!baseUrl || !secret) return;

  try {
    after(async () => {
      try {
        const res = await fetch(`${baseUrl}/api/qkit/sales-sync`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${secret}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ vendor_id: vendorId }),
          signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) console.error("nudgeStockkitSales failed", res.status);
      } catch (err) {
        // The name only: a fetch error message can carry the URL.
        console.error(
          "nudgeStockkitSales failed",
          err instanceof Error ? err.name : "unknown error",
        );
      }
    });
  } catch (err) {
    console.error("nudgeStockkitSales: scheduling failed", err);
  }
}
