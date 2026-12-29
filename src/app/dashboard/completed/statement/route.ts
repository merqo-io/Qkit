import { parseHistoryFilters } from "@/lib/vendor-orders/filters";
import { PAYMENT_LABELS } from "@/lib/vendor-orders/display";
import { statementCsv } from "@/lib/vendor-orders/statement";
import { loadEntitlement } from "@/lib/supabase/get-entitlement";
import { loadStatement } from "../statement-data";

export const dynamic = "force-dynamic";

const UNAUTHORIZED = () =>
  new Response("Sign in to download your statement.", { status: 401 });

function isRedirect(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

/**
 * Per-order CSV for the filters in the query string: the list's orders, minus
 * the abandoned checkouts the Cancelled list also shows. A fetch that gets redirected to login would save the login page as a
 * CSV, so a missing session or an unfinished onboarding answers 401 instead.
 */
export async function GET(request: Request) {
  const { user, vendor } = await loadEntitlement();
  if (!user || !vendor) return UNAUTHORIZED();

  const filters = parseHistoryFilters(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  let data;
  try {
    data = await loadStatement(filters);
  } catch (error) {
    if (isRedirect(error)) return UNAUTHORIZED();
    throw error;
  }
  if (data.failed) {
    return new Response("Could not load your orders.", { status: 500 });
  }
  const boothNames = new Map(data.booths.map((b) => [b.id, b.name]));
  const csv = statementCsv(
    data.rows,
    PAYMENT_LABELS,
    data.numberOf,
    (row) => boothNames.get(row.booth_id) ?? "",
  );
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
