import type { HistoryFilters } from "./filters";

/**
 * PostgREST `or` filter for orders that count as sales, shared by History, the
 * CSV statement, Insights and the stats reads so their totals agree. A
 * payment-first checkout gets its number only once it is paid for, so one with
 * no number and no payment claim was abandoned by the customer; counting it
 * would show a sale that never happened. A claimed payment counts before it is
 * numbered because the vendor still has to check the money. Test orders are a
 * separate `is_test` filter at each read. The one read that skips this is the
 * History list under `listsAbandonedOrders`, where nothing adds to money.
 */
export const REAL_ORDER_FILTER =
  "order_number.not.is.null,payment_status.in.(claimed,confirmed)";

/**
 * Whether the History list shows abandoned checkouts: only under the Cancelled
 * filter, so a vendor can find them without them counting as sales. An Overview
 * drill-down is left out because the count tapped there excludes them.
 */
export function listsAbandonedOrders(
  filters: Pick<HistoryFilters, "status" | "back">,
): boolean {
  return filters.status === "cancelled" && filters.back !== "overview";
}
