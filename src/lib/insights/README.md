# insights

Pure view-model functions for the vendor Insights overview of one business day.
No UI and no database calls: every function takes an array of order rows.

- `day-summary.ts`: business day keys, days out, month totals, comparison,
  money breakdown, what sold and the rush by hour.
- `format.ts`: `hourLabel`, `shortDayLabel` and `monthLabel`, hand-built so ICU
  locale data cannot change the text between server and browser.

A business day runs to 04:00 SGT, so an order at 01:30 on Sunday belongs to
Saturday. Money stays in integer cents; formatting happens in the UI. Revenue
counts non-cancelled orders whose `payment_status` is `confirmed` or
`not_required`.
