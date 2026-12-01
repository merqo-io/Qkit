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

| Gap                                              | Who has it                                                                                                            | Evidence or fee                                                                                                                                                                                                   | Note                                                                                                                                                                                                          |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discount codes                                   | Dinggo, Take.app (free plan), Cococart                                                                                | Own sites, 2026-11-30                                                                                                                                                                                             | Cheap gap. Build only when a paying vendor asks.                                                                                                                                                              |
| Customer updates by email or WhatsApp            | Dinggo (email on "Mark Ready"), Cococart (email), Tabao Us (WhatsApp S$0.03 a message), Take.app (WhatsApp, Business) | Own sites                                                                                                                                                                                                         | WhatsApp costs per message; Telegram and push are free.                                                                                                                                                       |
| Minimum order quantity per item                  | Tabao Us                                                                                                              | Seen 2026-07-27                                                                                                                                                                                                   | Small menu-schema gap, logged in the July scan.                                                                                                                                                               |
| Kitchen display on a second device               | Take.app, Cococart (add-on S$49 a month)                                                                              | Own sites                                                                                                                                                                                                         | Check whether the live board already covers it before logging as a gap.                                                                                                                                       |
| HitPay comparison (payment fee on event takings) | HitPay                                                                                                                | In-person PayNow 0.4% (min S$0.10); online PayNow under S$100 0.9% (min S$0.20); no monthly fee. No separate QR ordering rate is published, so which applies to scan-order-pay is unverified (checked 2026-12-01) | At an assumed S$8 average order the minimums bind: S$14 pass breaks even at about S$1,120 of takings if in-person rate applies (S$0.10 per order), about S$560 if the online rate applies (S$0.20 per order). |
| Delivery apps as price anchor                    | GrabFood (30% plus GST), foodpanda (unpublished, unofficial 15% to 40%)                                               | GrabFood official merchant page                                                                                                                                                                                   | Positioning, not a feature gap. Use "no 30% commission".                                                                                                                                                      |

## Where qkit leads

Queue number, live board, TV display, pickup kiosk, per-event S$14 pass, no transaction fee, no order cap on free. ~~No rival shows these at a booth.~~ Superseded 2026-12-01: see the corrected claim in the 2026-12-01 addendum.

## Open questions to verify

- Does the live board already work as a kitchen display on a second device?
- Which HitPay rate applies to QR scan-order-pay? HitPay publishes no separate QR ordering price. Its pricing page (https://hitpayapp.com/pricing) and restaurant page (https://hitpayapp.com/sg/solutions/restaurant-payment-solutions) list in-person PayNow 0.4% (min S$0.10), online PayNow 0.9% (min S$0.20) under S$100 and 0.65% + S$0.30 from S$100, no setup or monthly fee, and POS adds 0.2%. Neither page says which applies to a customer paying on their own phone from a table QR. Ask HitPay sales or test a live account. Break-even assumes an S$8 average order: 0.4% of S$8 is S$0.032, so the S$0.10 minimum applies (effective 1.25%, about S$1,120 of takings); online 0.9% of S$8 is S$0.072, so the S$0.20 minimum applies (effective 2.5%, about S$560).
- Is Dinggo's "$29" in SGD? Unconfirmed.

## Context

Competitors by segment:

| Segment                                      | Direct                               | Adjacent                                                        |
| -------------------------------------------- | ------------------------------------ | --------------------------------------------------------------- |
| Event booths and carts                       | HitPay                               | Cococart, Take.app, GrabFood, foodpanda                         |
| Hawkers                                      | HitPay, Warely, Hawker POS, Rewardly | EPOS, Dinggo, Tabao Us, Take.app, Cococart, GrabFood, foodpanda |
| Home-based preorder sellers (shopkit ground) | Dinggo, Tabao Us, Take.app, Cococart | none                                                            |

Deliveroo exited Singapore (announced 25 Feb 2026, service ended 4 Mar 2026) and is not a competitor. The one rival that is direct at the booth is HitPay, and its edge is payment (automatic PayNow confirmation, cards, GrabPay), not ordering. Rivals lead on the always-on storefront (store link, preorder pickup slots, delivery, discount codes), which is shopkit ground, not qkit's. GrabFood and foodpanda are adjacent and act as the price anchor more than a like-for-like rival.

How to compete:

1. Sell the booth, not the storefront.
2. HitPay is the real booth threat. The S$14 pass must beat HitPay's fee on a typical event's takings (break-even figures in the gaps table; the QR ordering rate is unverified, both scenarios given).
3. Use GrabFood's 30% service fee (plus GST) as the price anchor: "no 30% commission".
4. Cheap gaps first: discount codes, minimum order quantity, and the loopkit stamp shown in the qkit order by default. Build only when a paying vendor asks.
5. Hold preorder slots until event vendors ask for them.
6. Do not sell printing until a physical printer is verified.

Not verified in the source: Dinggo's customer and shop counts and entity, Tabao Us storefront pages (could not be fetched), several Take.app feature pages (read by title only), which HitPay rate applies to QR ordering (no separate price published), and physical printkit hardware.

## 2026-12-01 addendum

Added 2026-12-01 from the Merqo Business handoff doc. Record only; kit freeze and "sell before build" still apply, so nothing here is scheduled.

### New rivals

| Rival                                                       | Fit to qkit                                        | What it offers                                                                                                                                                                                                                                                                                          | Not stated or unverified                                                                                                                                                                                                                                       |
| ----------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hawker POS (Hawker Online, EISOL PTE LTD; hawkeronline.com) | Direct for hawkers, weaker for event carts         | POS for Singapore food stalls: Hawker POS, Hawker CFD customer display, self-ordering, and the HOPPY PayNow Soundbox (SIM-connected voice alert for confirmed PayNow payments). Software S$0 for POS, CFD and self-ordering, no subscription. Can run on existing EPOS hardware via web or Android app. | Hardware, setup, training, connectivity, payment processing, payouts and Soundbox fees are quoted or on own terms, amounts not published. Queue display, loyalty and inventory not shown. Event carts not stated. No UEN listed. No independent reviews found. |
| Rewardly (rewardly.sg)                                      | Direct, broadest feature match for hawkers         | Cloud POS, QR ordering (dine-in, takeaway, delivery, pre-order), queue and collection display, membership, points, vouchers, digital stamps. Payments: cash, PayNow, card, Tap to Pay. Dedicated hawkers page. Quote-based pricing, banner "Apply 1.8% MDR", POS app free on the App Store.             | Automatic PayNow confirmation not stated. Subscription prices not published. Event carts not stated. Queue display details not stated. No UEN stated. No independent reviews found.                                                                            |
| EPOS (EPOS Pte. Ltd.; epos.com.sg)                          | Adjacent, relevant to the later food-chain segment | Integrated POS (inventory, accounting, customers, ecommerce), EPOS360, Soundbox, EPOS Rewards (loyalty). PSG and EDGE pre-approved, up to 50%. SMEs in retail, F&B and minimart; hawkers and carts not specifically targeted.                                                                           | Fees not published. QR ordering and kiosk appear only in blog titles. A GoBusiness listing URL contains "201529028W", which looks like a UEN but is unverified as EPOS's own. No independent reviews found.                                                    |

### Gap rows changed

| Gap                               | Who has it now                                                                                             | Note                                                                                                                                                                                                       |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PayNow confirmation (automatic)   | Adds Hawker POS (automatic alert via the HOPPY PayNow Soundbox)                                            | Gap against qkit's manual "Mark paid & start". Rewardly lists PayNow; automatic confirmation not stated.                                                                                                   |
| Walk-up QR ordering               | Adds Hawker POS (self-ordering product) and Rewardly (QR ordering: dine-in, takeaway, delivery, pre-order) | Event-cart offering of both is not stated (absence not confirmed).                                                                                                                                         |
| Queue and customer display        | Rewardly (queue and collection display listed), Hawker POS (customer display, CFD)                         | Details not stated for either. Neither is shown to offer a customer queue number or pickup kiosk. Hawker POS queue display not shown.                                                                      |
| Loyalty built into the order flow | Adds Rewardly (membership, points, vouchers, digital stamps). EPOS sells EPOS Rewards inside its POS       | Strongest form of the gap, and Rewardly includes stamps. Hawker POS loyalty not shown.                                                                                                                     |
| Discount codes                    | Rewardly lists vouchers                                                                                    | Hawker POS not checked.                                                                                                                                                                                    |
| Preorder with pickup slots        | Rewardly lists pre-order                                                                                   | Slots not stated. Hawker POS not checked.                                                                                                                                                                  |
| Delivery                          | Rewardly lists delivery as an ordering mode                                                                | Hawker POS not checked.                                                                                                                                                                                    |
| Free tier and price context       | Hawker POS software is S$0 (no subscription); Rewardly POS app is free on the App Store                    | The pitch cannot rest on "cheap software" alone. qkit leads on published prices, a start with no sales call and no hardware: Hawker POS quotes hardware and fees separately, Rewardly prices by quotation. |

### Corrected lead claim

The 2026-11-30 claim "No rival shows these at a booth" is superseded. Rewardly lists a queue and collection display and Hawker POS a customer display, so qkit is no longer uncontested on queue display. The corrected claim: no rival shows all of queue number, TV board and kiosk together. Neither new rival is shown to offer a customer queue number or pickup kiosk, and Rewardly's display details are not stated.

## Source

`Merqo Business/docs/business/2026-11-30-competitor-gaps-and-kit-handoff.md` (section "Handoff: qkit", plus sections 3 to 6 and 8).
