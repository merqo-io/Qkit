# customer-alerts

## Purpose

The "Customer alerts" user-guide article: what customers see at each order stage and how ready alerts reach them.

## Contents

- `customer-alerts.ts` — exports `article` (`HelpArticle`, category `customer-alerts`): title, summary, `reviewed` date, the `uiLabels` the body quotes, the `covers` source files (alert, push and customer-notify code, the settings form) and the `body` blocks.

## Conventions

- Keep `uiLabels` and `covers` in step with the text; the drift test in `../help-content.test.ts` checks them.
- Bump `reviewed` whenever the article is re-checked, including when only the TV display copy it describes changes (the article names the screen but does not quote its lines). Last re-checked 2026-12-31 against the Send test button on the Profile page's Telegram alerts card; before that 2026-12-30 against the card itself; before that 2026-12-30 against the alert sheet's Telegram Connect button; before that 2026-12-24 against the board's button names; before that 2026-12-06 against the Telegram ready message (daily-reset display number, booth name, Track order button) and the Connected on Telegram state; before that 2026-12-05 against the email change (email is now an emailed receipt on the order page, no longer a ready alert); before that 2026-12-04 against the checkout change; before that 2026-12-03 against the ready state (large order number, phone buzz); before that 2026-12-01 against the Board settings wait-estimate wording: the status-page paragraph now names the 20-order sample and Backup prep time.

## Parent

[help](../README.md)
