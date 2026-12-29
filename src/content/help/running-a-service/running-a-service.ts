import type { HelpArticle } from "../types";

export const article: HelpArticle = {
  slug: "running-a-service",
  category: "running-a-service",
  title: "Running a service",
  summary:
    "Work the live board, log walk-up orders, restart the count, use a second screen and show the TV screen.",
  reviewed: "2026-12-29",
  uiLabels: [
    "Live orders",
    "Incoming",
    "Preparing",
    "Ready",
    "Start",
    "Start all",
    "Mark ready",
    "Complete",
    "Move back",
    "Undo",
    "Move back to ready",
    "Check payment",
    "Hold prep until arrival",
    "Tap on their phone",
    "Scan a QR code at the counter",
    "Arrival poster",
    "Not here yet",
    "Customer is here",
    "Bump to front",
    "Cancel order",
    "Select",
    "Select all",
    "Clear all",
    "Pick orders",
    "New order",
    "New walk-up order",
    "Customer name",
    "Add items to order",
    "Add order",
    "Discount code (optional)",
    "Apply",
    "Manage stock",
    "Discard this order?",
    "Open payment screen",
    "Done",
    "Walk-up entry by default",
    "Start new service",
    "Start a new service?",
    "Customer screen",
    "Open the screen",
    "Copy the link",
    "Enable sound",
  ],
  covers: [
    "src/app/dashboard/realtime-order-board.tsx",
    "src/app/dashboard/board-booths.tsx",
    "src/app/dashboard/walkup-order-dialog.tsx",
    "src/app/dashboard/walkup-pay-step.tsx",
    "src/app/dashboard/board-batch.tsx",
    "src/app/dashboard/completed/[orderId]/move-back-button.tsx",
    "src/app/dashboard/start-service-button.tsx",
    "src/app/dashboard/customer-screen-dialog.tsx",
    "src/app/dashboard/board-sound-chip.tsx",
    "src/components/board/order-card-parts.tsx",
    "src/lib/orders.ts",
  ],
  body: [
    {
      type: "paragraph",
      text: "Your dashboard is the live board. This guide covers a normal service from the first order to the last pickup, plus the extras you will reach for when it gets busy.",
    },

    { type: "heading", level: 2, text: "Read the live board" },
    {
      type: "paragraph",
      text: "The board is headed Live orders. New orders arrive by themselves, with no refresh, and each one chimes and shows a short message. A pay-first order does this once the customer says they have paid. A small notice appears if the connection drops, and the board then checks for new orders every 15 seconds while it is on screen.",
    },
    {
      type: "bullets",
      items: [
        "Incoming holds orders you have not started yet.",
        "Preparing holds orders you have started and are making. Ready holds orders waiting for collection.",
        "On a phone or tablet, switch between the three lists with the tabs at the top.",
        "With more than one booth, filter the board by booth and sort by order age.",
      ],
    },
    {
      type: "link",
      text: "Board not updating? See Troubleshooting",
      href: "/dashboard/help/troubleshooting",
    },

    { type: "heading", level: 2, text: "Take an order from start to pickup" },
    {
      type: "steps",
      items: [
        "A new order appears under Incoming. Tap Start to begin making it.",
        "When the order is ready, tap Mark ready. The customer sees it change on their status page.",
        "When they collect it, tap Complete. The order leaves the board.",
      ],
    },
    {
      type: "tip",
      text: "Tapped too early? Open the three-dot menu on the ticket and choose Move back to put the order back one step.",
    },
    {
      type: "tip",
      text: "Completed the wrong order? The ticket leaves the board at once, and a message with Undo stays up for a few seconds. Tap Undo to put the order back in Ready. After the message has gone, open Insights, choose History, open the order and tap Move back to ready. This works on the day the order was completed (the day runs to 4am), including orders that auto-clear completed. Neither changes the payment.",
    },
    {
      type: "paragraph",
      text: "Several orders waiting in Incoming? Tap Start all to start every one in a single tap.",
    },
    {
      type: "paragraph",
      text: "To push an urgent order up the queue, open the three-dot menu on its ticket and choose Bump to front. The same menu has Cancel order.",
    },

    { type: "heading", level: 2, text: "Wait for the customer to arrive" },
    {
      type: "paragraph",
      text: "With Hold prep until arrival on, a new ticket says Not here yet and has no Start button. In the booth settings, choose how customers say they have arrived: Tap on their phone, on their order page, or Scan a QR code at the counter.",
    },
    {
      type: "steps",
      items: [
        "For the counter scan, save the booth, then open its QR page and choose Arrival poster.",
        "Print it and put it on your counter. It is not the ordering poster: it does not take new orders.",
        "Customers scan it when they arrive and confirm their order.",
      ],
    },
    {
      type: "paragraph",
      text: "If the scan does not work, ask for the order number, open the three-dot menu on that ticket and choose Customer is here. It is only on booths that use the counter scan. An order with a payment to check shows Check payment first.",
    },

    { type: "heading", level: 2, text: "Orders with a payment to check" },
    {
      type: "paragraph",
      text: "A ticket that needs a payment check shows payment buttons. Marking an order ready or complete does not mark it paid, so tap Check payment on the ticket to confirm it.",
    },
    {
      type: "link",
      text: "Payments",
      href: "/dashboard/help/payments",
    },

    { type: "heading", level: 2, text: "Add a walk-up order" },
    {
      type: "paragraph",
      text: "For a customer at your counter who is not scanning the QR.",
    },
    {
      type: "steps",
      items: [
        "Tap New order at the top of the board. A window titled New walk-up order opens.",
        "With more than one booth, pick the booth first.",
        "Tap the items the customer wants. Items with options open a short picker. If your menu has sections, tap a section name at the top to jump to it.",
        "Optionally type a Customer name. If you leave it blank the order is called Walk-up.",
        "If you have a discount code, type it under Discount code (optional) and tap Apply.",
        "Tap the button at the bottom, which reads Add items to order until you add something, then reads Add order with the item count and total.",
        "If the booth takes payment, the window then shows the amount and an Open payment screen link to PayKit, where you take and confirm the payment. Tap Done to carry on; the ticket updates once PayKit confirms.",
      ],
    },
    {
      type: "paragraph",
      text: "While the window has items in it, tapping outside does not close it. Cancel, the close button and the Escape key ask Discard this order? first.",
    },
    {
      type: "paragraph",
      text: "For a one-off event where staff enter every order, turn on the Walk-up entry by default switch in the Order flow section of the booth settings. The window then clears itself for the next customer after each order.",
    },
    {
      type: "note",
      text: "Orders you key in yourself are not held to the booth's per-order item limit. Items that are sold out cannot be added. To mark an item sold out or put it back, tap Manage stock in the window, then tap the item.",
    },

    { type: "heading", level: 2, text: "Finish many orders at once" },
    {
      type: "paragraph",
      text: "At the end of a rush or an event, clear the board in a few taps.",
    },
    {
      type: "steps",
      items: [
        "Tap Select on the board. A bar appears along the bottom.",
        "Tick the preparing or ready orders you want, or tap Select all. Tap Clear all to untick everything.",
        "Tap Mark N ready for ones still being made, or Complete N for ones already ready. N is the number of ticked orders the button will move. With nothing ticked the button reads Pick orders.",
        "A message confirms how many moved and carries an Undo button for a few seconds.",
      ],
    },
    {
      type: "note",
      text: "Select works on orders that are being made or ready. Incoming orders use Start all instead.",
    },

    { type: "heading", level: 2, text: "Start or restart the service count" },
    {
      type: "paragraph",
      text: "A daily item limit counts every item sold today, and each Sold-out limit counts that item. Both start again from zero at midnight. If you run a morning and an afternoon service, you can restart them yourself.",
    },
    {
      type: "steps",
      items: [
        "Find the booth in the board's booth list and tap its New service button (it shows the day's count when the booth has a daily limit, and just the label when it only has Sold-out limits), or open the booth's edit page and tap Start new service under Limits.",
        "Check the booth name in the Start a new service? window, then confirm with Start new service.",
        "The counts go back to 0, so the daily item limit and every Sold-out limit are full again. Orders already placed are not changed.",
      ],
    },
    {
      type: "note",
      text: "The restart button only appears for a booth that has a daily item limit or a Sold-out limit on at least one item.",
    },
    {
      type: "link",
      text: "Set a daily item limit in Menu and stock",
      href: "/dashboard/help/menu-and-stock",
    },

    { type: "heading", level: 2, text: "Use a second screen for prep" },
    {
      type: "paragraph",
      text: "The live board works as a prep display. Sign in to qkit on a second phone, tablet or laptop with the same email and password as the counter device. Both devices show the same Live orders, and each new order and each change, such as Start, Mark ready or Move back, appears on the other within a moment, with no refresh.",
    },
    {
      type: "steps",
      items: [
        "On the second device, open qkit in the browser and sign in with your usual account.",
        "Open the dashboard. It opens on the live board.",
        "Tap anywhere on the board once so that device can chime for new orders. Browsers need a tap before they play sound, so do this again after reloading the page. If you see Enable sound, tap it.",
        "Stop the screen from sleeping: raise the screen timeout in the device settings, or keep it on a charger with auto-lock set to Never.",
      ],
    },
    {
      type: "tip",
      text: "Signing in on a second device does not sign out the first. The prep device can tap Start and Mark ready while the counter takes walk-up orders.",
    },
    {
      type: "paragraph",
      text: "Customers need their own screen. Use the Customer screen on a TV or monitor facing the queue, so the prep display can stay on the board.",
    },

    { type: "heading", level: 2, text: "Show the Customer screen" },
    {
      type: "paragraph",
      text: "The Customer screen is a big-number queue display. It shows which orders are being made and which are ready to collect, and needs no login.",
    },
    {
      type: "steps",
      items: [
        "Tap Customer screen on the board, or the TV icon on a booth card on the Booths page. With several booths, choose which one to show.",
        "For a TV or monitor plugged into this computer, tap Open the screen. A new window opens. Drag it onto the TV and make it full screen.",
        "For an iPad or another device, scan the code in the window with its camera, or tap Copy the link and open it there.",
      ],
    },
    {
      type: "tip",
      text: "If nothing opens, your browser probably blocked the pop-up. Allow pop-ups for QKit, or use the code or link instead.",
    },
    {
      type: "paragraph",
      text: "Preparing sits on the left and Ready for pickup, which is wider, on the right. Tap Show QR (top right, faint until you move the mouse or tap) to cover the screen with your ordering QR code. It closes by itself when the first new order comes in, or tap Close. To show each customer's first name under their number, turn on Show customer names on the Customer screen in Settings, under Board display. Anyone near the screen can read the names.",
    },
    {
      type: "paragraph",
      text: "The Customer screen and the live board each have their own text size. For the live board, open your account menu and choose Preferences, then Text size. The Customer screen has its own A- and A+ control (50% to 200%, starting at 85%) with a percentage button to reset, at the top right, faint until you hover over it or tap it. Each screen remembers its own size on that device, so you can leave browser zoom at 100%.",
    },
  ],
};
