# running-a-service

## Purpose

The "Running a service" user-guide article: work the live board, log walk-up orders, restart the count, use a second screen and show the TV screen.

## Contents

- `running-a-service.ts` — exports `article` (`HelpArticle`, category `running-a-service`): title, summary, `reviewed` date, the `uiLabels` the body quotes, the `covers` source files and the `body` blocks.

## Conventions

- Keep `uiLabels` and `covers` in step with the text; the drift test in `../help-content.test.ts` checks them.
- Bump `reviewed` whenever the article is re-checked.
- Name the ticket buttons exactly as the board does (`ADVANCE` in `src/lib/orders.ts`). Complete offers Undo in a toast and the order detail page has "Move back to ready"; earlier steps use Move back in the ticket menu.

## Parent

[help](../README.md)

- The arrival section follows the booth form's method picker, the arrival poster and the ticket's "Customer is here" item.
