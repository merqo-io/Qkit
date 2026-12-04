# email

## Purpose

Server-only helpers for the optional "your order is ready" email. The address is
stored by `subscribeReadyEmail` (`src/app/order/[boothId]/[orderNumber]/email-actions.ts`, called from the order status page after ordering) in `qkit.order_ready_emails` (migration 0131,
service-role only, kept off `qkit.orders` because that table is in the Realtime
publication) and sent when `advanceOrder` moves an order to Ready.

## Contents

- `resend.ts` — `emailConfigured()` (both `RESEND_API_KEY` and `RESEND_FROM` set; logs once if not) `readyEmailAvailable()` (the same check, for the page to hide the email row) and `sendEmail(message)`, a `fetch` POST to `https://api.resend.com/emails` with an 8 second timeout. Never throws; returns whether Resend accepted it. No SDK dependency.
- `order-ready.ts` — `escapeHtml`, `buildOrderReadyEmail` (subject, plain text and simple HTML; booth name and order number escaped in the HTML) and `sendOrderReadyEmail(orderId)`. It deletes the order's row first (the claim), so a repeat Ready cannot send twice and the address is gone either way, then sends. A failed send is not retried. Never throws.
- `email.test.ts` — tests the content and escaping, the Resend request (fetch mocked), the skip when env is unset, and the single send and failure paths.

## Parent

[lib](../README.md)
