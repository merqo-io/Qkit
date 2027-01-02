import type { HelpArticle } from "../types";

export const article: HelpArticle = {
  slug: "payments",
  category: "payments",
  title: "Payments",
  summary:
    "See which orders are paid, check a customer's payment and settle walk-up orders.",
  reviewed: "2027-01-02",
  uiLabels: [
    "Take payment",
    "Set up payments in PayKit",
    "Check payment",
    "Says paid",
    "Not paid yet",
    "Payment sent. The booth is checking it.",
    "Tapped by mistake? Undo",
    "Payment confirmed",
    "Checking payment",
    "Paid",
    "Open payment screen",
    "Done",
    "PayKit booking ID",
  ],
  covers: [
    "src/components/board/order-card-parts.tsx",
    "src/components/board/order-card.tsx",
    "src/app/api/paykit/payment-status/route.ts",
    "src/app/dashboard/booths/payment-section.tsx",
    "src/app/dashboard/booths/booking-status-section.tsx",
    "src/app/dashboard/walkup-pay-step.tsx",
    "src/app/order/[boothId]/pay/page.tsx",
    "src/app/order/[boothId]/[orderNumber]/pay-panel.tsx",
    "src/lib/paykit/client.ts",
    "src/lib/ticket.ts",
  ],
  body: [
    {
      type: "paragraph",
      text: "QKit does not process payments itself. Your payment details and the customer's payment page belong to PayKit, a sibling merqo app. This guide covers what you set up in QKit, what customers see, and what the board shows. You check a customer's payment from the board, and PayKit records your answer.",
    },

    { type: "heading", level: 2, text: "Set up payment for a booth" },
    {
      type: "steps",
      items: [
        "Go to Booths, tap Edit on your booth and open the Payment section.",
        "If the line under the switch says no payment details are on file, tap Set up payments in PayKit. It opens PayKit in a new tab, where you enter your payment details once.",
        "Come back to QKit and turn on Take payment.",
        "Tap Save booth.",
      ],
    },
    {
      type: "bullets",
      items: [
        "Your details are kept in PayKit and shared by every booth. QKit only names what is on file, for example a QR paid to your name. A link in the section reopens PayKit when you need to change them.",
        "Take payment is locked off until PayKit has something on file. It is also locked if QKit cannot reach PayKit, and the booth keeps its current setting.",
        "With Take payment off, customers just join the queue and settle up with you at the counter.",
      ],
    },

    { type: "heading", level: 2, text: "What the customer sees" },
    {
      type: "steps",
      items: [
        "The customer places an order. When the booth takes payment, they are sent to PayKit's own payment page and pay there.",
        "They come back to the order page, which shows Checking payment beside the total. They get their order number once payment has been sent.",
        "If they tapped by mistake, Tapped by mistake? Undo puts the order back to unpaid so they can pay again.",
        "When you confirm, that changes to Paid on its own.",
      ],
    },
    {
      type: "note",
      text: "If an unpaid order is cancelled or expires, the customer sees a message telling them not to pay for it.",
    },

    { type: "heading", level: 2, text: "Check payment from the board" },
    {
      type: "paragraph",
      text: "When a customer says they paid, the ticket shows a blue Says paid band and its one button becomes Check payment. It opens a pop-up on the board with the customer's screenshot, where you accept the payment or mark it as not received.",
    },
    {
      type: "bullets",
      items: [
        "Says paid: tap Check payment on the ticket. The pop-up asks Did this payment arrive? Look at the screenshot (tap it to enlarge), check that the money landed, then tap Yes, start order or Not received.",
        "Yes, start order moves a new order to Preparing. The button says Yes, accept payment when accepting does not start the order: it has already started, or the booth is waiting for the customer to arrive.",
        "If PayKit has a warning about the payment, it shows in a red box headed Check your bank app first. Tap It arrived, look in your bank app, then confirm. A screenshot can be reused or edited, and accepting can't be undone.",
        "Not received sends the order back to unpaid and the customer can pay again.",
        "When other payments are waiting, the pop-up offers Check next payment after you accept, longest waiting first. Back to board closes it.",
        "The pop-up also has an Open in PayKit link, for when it cannot load.",
        "If an update from PayKit does not reach QKit, an open board checks with PayKit and catches up within a few minutes. This covers orders placed in the last 6 hours.",
        "If PayKit already shows an order as paid, it cannot be cancelled. If the customer's claim had not reached your board yet, Cancel stops once and shows it, so you can check the payment first.",
        "A cancelled order stays cancelled, whatever PayKit says. If a payment arrives for one and your Telegram alerts are connected, you get a message so you can refund the customer.",
      ],
    },

    { type: "heading", level: 2, text: "Payment is separate from pickup" },
    {
      type: "paragraph",
      text: "Marking an order ready or complete never marks it paid. Only accepting the payment does that. This keeps your records honest when a customer collects before paying.",
    },
    {
      type: "bullets",
      items: [
        "A completed order leaves the board. If it is still unpaid, History shows it as Unpaid, and you can settle it in PayKit.",
        "A cancelled order never asks for payment.",
        "If PayKit cannot be reached, pickup still works and the order stays unpaid.",
      ],
    },

    { type: "heading", level: 2, text: "Walk-up orders" },
    {
      type: "paragraph",
      text: "When you key in an order for someone at the counter and the booth takes payment, the order dialog ends on a payment step. It shows the amount to pay and an Open payment screen link to PayKit's counter page, where the customer pays and you confirm.",
    },
    {
      type: "bullets",
      items: [
        "Confirm the payment in PayKit, or from Check payment on the ticket. The ticket updates once you do.",
        "Tap Done to close the step. The ticket stays unpaid until the payment is confirmed and keeps its own Check payment button.",
        "If the payment screen cannot load, use Check payment on the ticket instead.",
      ],
    },

    { type: "heading", level: 2, text: "Event bookings" },
    {
      type: "paragraph",
      text: "A booth with Walk-up entry by default turned on has an optional PayKit booking ID box. If you have set up a deposit and balance booking in PayKit, paste its ID there and save. The booth's edit page then shows whether the deposit and balance are paid.",
    },
    {
      type: "link",
      text: "Payment stuck? See Troubleshooting",
      href: "/dashboard/help/troubleshooting",
    },
  ],
};
