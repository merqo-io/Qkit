/**
 * PostgREST `or` filter for orders that count as sales, shared by History, the
 * CSV statement, Insights and the stats reads so their totals agree. A
 * payment-first checkout gets its number only once it is paid for, so one with
 * no number and no payment claim was abandoned by the customer; counting it
 * would show a sale that never happened. A claimed payment counts before it is
 * numbered because the vendor still has to check the money. Test orders are a
 * separate `is_test` filter at each read.
 */
export const REAL_ORDER_FILTER =
  "order_number.not.is.null,payment_status.in.(claimed,confirmed)";
