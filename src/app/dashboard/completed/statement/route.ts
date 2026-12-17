import { parseHistoryFilters } from "@/lib/vendor-orders/filters";
import { PAYMENT_LABELS } from "@/lib/vendor-orders/display";
import { statementCsv } from "@/lib/vendor-orders/statement";
import { loadStatement } from "../statement-data";

export const dynamic = "force-dynamic";

/** Per-order CSV for the filters in the query string, the same set the list shows. */
export async function GET(request: Request) {
  const filters = parseHistoryFilters(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  const data = await loadStatement(filters);
  if (data.failed) {
    return new Response("Could not load your orders.", { status: 500 });
  }
  return new Response(statementCsv(data.rows, PAYMENT_LABELS, data.numberOf), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
