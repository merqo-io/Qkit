# plans

## Purpose

The "Plans" user-guide article: what Free and Pro include, the optional Event Pass and what "Over plan limit" means.

## Contents

- `plans.ts` — exports `article` (`HelpArticle`, category `plans`): title, summary, `reviewed` date, the `uiLabels` the body quotes, the `covers` source files (`src/lib/plan.ts`, booth access and the plan, booths and stats pages; the body also states the today-and-yesterday window and the Free-only Powered by merqo line) and the `body` blocks.

## Conventions

- Keep `uiLabels` and `covers` in step with the text; the drift test in `../help-content.test.ts` checks them.
- Bump `reviewed` whenever the article is re-checked, in particular after a plan or limit change in `src/lib/plan.ts`.
- Plan changes happen in the merqo account, which the Plan page links to.

## Parent

[help](../README.md)
