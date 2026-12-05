# email

## Purpose

Server-only helpers for the optional emailed order receipt. A customer taps
"Email me a receipt" on the order status page; `emailReceipt`
(`src/app/order/[boothId]/[orderNumber]/email-actions.ts`) checks the order
token, builds the receipt and sends it at once. The address is used for that one
send only: it is never stored or logged.

## Contents

- `resend.ts` — `emailConfigured()` (both `RESEND_API_KEY` and `RESEND_FROM` set; logs once if not), `emailAvailable()` (the same check, for the page to hide the receipt control) and `sendEmail(message)`, a `fetch` POST to `https://api.resend.com/emails` with an 8 second timeout. Never throws; returns whether Resend accepted it. No SDK dependency.
- `order-receipt.ts` — `buildOrderReceiptEmail` (subject "Your receipt from <booth> (order #<n>)", plain text and simple single-column HTML; every user or vendor string escaped; date and time in Asia/Singapore), `paymentLine` (the paid, claimed, pending and pay-at-the-stall wording), `formatCents` (a server-safe SGD formatter, because `@merqo/ui` is client-only) and `escapeHtml`. Amounts, discount and total show only when the order is priced.
- `email.test.ts` — tests the receipt content, escaping, payment variants, discount, missing order number and Singapore time, plus the Resend request (fetch mocked) and the skip when env is unset.

## Parent

[lib](../README.md)
