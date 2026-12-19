import type { FaqGroup } from "@merqo/ui";

export const FAQ_TITLE = "Frequently asked questions";

export const FAQ_INTRO =
  "Short answers about how QKit works at a booth, what it costs, and what it does with your orders and your customers' details.";

export const FAQ_GROUPS: FaqGroup[] = [
  {
    id: "getting-started",
    heading: "Getting started",
    rows: [
      {
        q: "Do my customers need an app?",
        a: "No. They scan the QR and order in their phone browser, then track the order on the same page.",
      },
      {
        q: "What do I need at the booth?",
        a: "A phone, tablet or laptop with a browser for the board, and your printed QR poster. No special hardware.",
      },
      {
        q: "How do I get set up?",
        a: "Sign up with Google or an email and password, make a booth, add your menu items, then print or download the QR poster. Scan your own QR and place a test order to check it works.",
      },
      {
        q: "What do my customers have to give me?",
        a: "Their name. A phone number is optional, so you can recognise them next time. The order form tells them what the details are used for. If they give a number, merqo may use it to recognise them across other merqo kits too.",
      },
    ],
  },
  {
    id: "day-to-day",
    heading: "Day to day",
    rows: [
      {
        q: "What if an item runs out or an order is wrong?",
        a: 'A customer who orders an item as it runs out sees "Sorry, an item just sold out. Please adjust your order." If an order is wrong, open the three-dot menu on its ticket on your board and choose Cancel order.',
      },
    ],
  },
  {
    id: "cost-and-plans",
    heading: "Cost and plans",
    rows: [
      {
        q: "Is it free, and is QKit finished?",
        a: "QKit finished its pilot in Sep 2026 and is open for founding vendors. Try Pro free for 30 days, starting at your first order. Free stays free: the whole order flow, including ready alerts.",
      },
      {
        q: "Who runs QKit, and what if I want to stop?",
        a: "QKit is a personal software project built and run by Clarence Lee. merqo is not registered with ACRA or incorporated as a company. You can email legal@merqo.io to cancel or to ask for an export of your data.",
      },
    ],
  },
];
