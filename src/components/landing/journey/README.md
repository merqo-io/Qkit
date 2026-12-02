# landing/journey

## Purpose

The "How it works" story below the hero: one order, two screens. The visitor
follows order 0042 across the customer's phone and the vendor's tablet, both
driven by one reducer. Client state only: no network, server actions or
database.

## Contents

- `try-it.tsx` - `TryIt`, called with no props. Renders the shared `DeviceStory` from `@merqo/ui` with `id="how"` and fills it with QKit's steps, screens, copy and reducer. Owns the 10 second auto-clear timer, the reduced-motion handling and the call to `followStep` after a tap.
- `try-it-state.ts` - the pure reducer and helpers: `STEP_OF` (stage to step), `CANON` (step to stage), `focusOf`, `cuedScreen`, `tabSubtitle`, `tabFlashes`, `stepAfter`, `announcement`. Start jumps to step 3; "2 Start" with the phone showing switches to the board; an act never switches screens on a phone.
- `story-phone.tsx` - the customer's phone: a working menu, then the real status page parts (`StageTrack`, `WaitEstimate`, `statusCopy`) for order 0042.
- `story-board.tsx` - the vendor's tablet: tickets from the real `Ticket`, `TicketItems` and `TicketFooter`. Landscape with two columns from 960px, portrait with one column below. "Mark Picked Up" shows a draining 10 second countdown labelled as a sample, since the vendor sets the real delay.
- `story-steps.ts` - the three step texts.
- `*.test.ts(x)` - reducer tests and a DOM test for the tabs, the "Tap to continue" cue, the single live region, the tap auto-scroll and the reduced-motion finished state.

Shared with `@merqo/ui` (`DeviceStory`, `Cue`, `useWide`, `useFitScale`): the section shell, the stepper and device tabs below 960px, the sticky device pair and scroll-to-step picker from 960px, the tap auto-scroll (`followStep`), the "Play it again" row, the single `aria-live` region, the fit-to-column zoom and the pulsing `Cue` ring. Layout details such as the bottom padding and the stable page height when tabs switch live and are tested there. Staying in QKit: the reducer, the step texts, the phone and tablet screens and the product copy.

Below 960px one device shows at a time. The hidden one's tab flashes "Tap to continue" when the next action is on it. With reduced motion the story shows its finished state with no animation (applied before first paint, and live when the setting changes). On a wide page the step list still highlights the step whose top passes the viewport middle; that is local highlight state and leaves the finished devices alone.
