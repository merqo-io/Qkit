# Competitor gaps (2026-11-30)

Record only, dated 2026-11-30. Kit freeze and "sell before build" are in force, so this is not a work plan. Raise an item when a paying vendor asks.

## What qkit ships today

- Walk-up QR ordering with no login (`PRODUCT.md:24-28`).
- Live board with Incoming, Preparing and Ready, public TV queue display, pickup kiosk (`CHANGELOG.md:43-55`).
- PayNow confirmed by the vendor tapping "Mark paid & start" (`src/content/help/payments/payments.ts:88`).
- Customer alerts by Telegram and browser push only (`src/content/help/customer-alerts/customer-alerts.ts:11-13,60`).
- Free tier: 1 booth, 6 items, 3 option groups, no order cap. Stock caps and auto-close are paid only (`src/lib/plan.ts:67-95`).
- Not found in code: discount codes, preorder pickup slots, delivery, minimum order quantity, email, SMS or WhatsApp updates, custom domain.
- Pricing context: Free, S$14 event pass (up to 3 days), Pro S$19.90 a month or S$199 a year, founders S$14.90 a month for life, charging from 1 Jan 2027.

## Gaps

| Gap                                              | Who has it                                                                                                            | Evidence or fee                                                 | Note                                                                                                |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Discount codes                                   | Dinggo, Take.app (free plan), Cococart                                                                                | Own sites, 2026-11-30                                           | Cheap gap. Build only when a paying vendor asks.                                                    |
| Customer updates by email or WhatsApp            | Dinggo (email on "Mark Ready"), Cococart (email), Tabao Us (WhatsApp S$0.03 a message), Take.app (WhatsApp, Business) | Own sites                                                       | WhatsApp costs per message; Telegram and push are free.                                             |
| Minimum order quantity per item                  | Tabao Us                                                                                                              | Seen 2026-07-27                                                 | Small menu-schema gap, logged in the July scan.                                                     |
| Kitchen display on a second device               | Take.app, Cococart (add-on S$49 a month)                                                                              | Own sites                                                       | Check whether the live board already covers it before logging as a gap.                             |
| HitPay comparison (payment fee on event takings) | HitPay                                                                                                                | In-person PayNow 0.4% (min S$0.10); QR ordering rate unverified | S$14 pass breaks even with HitPay at about S$3,500 of takings at 0.4%, about S$1,270 at about 1.1%. |
| Delivery apps as price anchor                    | GrabFood (30% plus GST), foodpanda (unpublished, unofficial 15% to 40%)                                               | GrabFood official merchant page                                 | Positioning, not a feature gap. Use "no 30% commission".                                            |

## Where qkit leads

Queue number, live board, TV display, pickup kiosk, per-event S$14 pass, no transaction fee, no order cap on free. No rival shows these at a booth.

## Open questions to verify

- Does the live board already work as a kitchen display on a second device?
- Which HitPay rate applies to QR scan-order-pay (in-person 0.4% or an online rate)? Unverified.
- Is Dinggo's "$29" in SGD? Unconfirmed.

## Context

Competitors by segment:

| Segment                                      | Direct                               | Adjacent                                                  |
| -------------------------------------------- | ------------------------------------ | --------------------------------------------------------- |
| Event booths and carts                       | HitPay                               | Cococart, Take.app, GrabFood, foodpanda                   |
| Hawkers                                      | HitPay, Warely                       | Dinggo, Tabao Us, Take.app, Cococart, GrabFood, foodpanda |
| Home-based preorder sellers (shopkit ground) | Dinggo, Tabao Us, Take.app, Cococart | none                                                      |

Deliveroo exited Singapore (announced 25 Feb 2026, service ended 4 Mar 2026) and is not a competitor. The one rival that is direct at the booth is HitPay, and its edge is payment (automatic PayNow confirmation, cards, GrabPay), not ordering. Rivals lead on the always-on storefront (store link, preorder pickup slots, delivery, discount codes), which is shopkit ground, not qkit's. GrabFood and foodpanda are adjacent and act as the price anchor more than a like-for-like rival.

How to compete:

1. Sell the booth, not the storefront.
2. HitPay is the real booth threat. The S$14 pass must beat HitPay's fee on a typical event's takings (break-even figures in the gaps table; the 1.1% rate is unverified).
3. Use GrabFood's 30% service fee (plus GST) as the price anchor: "no 30% commission".
4. Cheap gaps first: discount codes, minimum order quantity, and the loopkit stamp shown in the qkit order by default. Build only when a paying vendor asks.
5. Hold preorder slots until event vendors ask for them.
6. Do not sell printing until a physical printer is verified.

Not verified in the source: Dinggo's customer and shop counts and entity, Tabao Us storefront pages (could not be fetched), several Take.app feature pages (read by title only), the HitPay QR ordering rate, and physical printkit hardware.

## Source

`Merqo Business/docs/business/2026-11-30-competitor-gaps-and-kit-handoff.md` (section "Handoff: qkit", plus sections 3 to 6 and 8).
