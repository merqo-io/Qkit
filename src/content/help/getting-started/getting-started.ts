import type { HelpArticle } from "../types";

export const article: HelpArticle = {
  slug: "getting-started",
  category: "getting-started",
  title: "Getting started",
  summary: "Build your first booth, print the QR and take your first order.",
  reviewed: "2027-01-02",
  uiLabels: [
    "Create account",
    "Continue with Google",
    "Set up your booth",
    "Business name",
    "What do you sell?",
    "Open my booth",
    "Add your first booth",
    "Go live",
    "Hold prep until arrival",
    "I'm here, start my order",
    "New booth",
    "Booth name",
    "Open for orders",
    "Save booth",
    "Add item",
    "Item name",
    "Price",
    "Save menu",
    "Scan to order",
    "Print",
    "Download PNG",
    "Regenerate QR",
    "Resume booth",
    "Incoming",
    "Preparing",
    "Ready",
  ],
  covers: [
    "src/app/(auth)/login/page.tsx",
    "src/app/dashboard/booths/booth-form.tsx",
    "src/app/dashboard/booths/menu-manager.tsx",
    "src/app/dashboard/booths/menu-editor.tsx",
    "src/app/dashboard/booths/[boothId]/qr/booth-qr-poster.tsx",
    "src/app/dashboard/booths/[boothId]/qr/regenerate-button.tsx",
    "src/app/dashboard/page.tsx",
    "src/app/dashboard/realtime-order-board.tsx",
  ],
  body: [
    {
      type: "paragraph",
      text: "This page takes you from a new account to your first order on the board. It needs about ten minutes: sign up, name your business, change the sample menu to yours, open the booth, then put the QR where customers can scan it.",
    },

    { type: "heading", level: 2, text: "Create your account" },
    {
      type: "steps",
      items: [
        "Open the QKit sign-up page and choose Create account, or choose Continue with Google.",
        "If you used an email and password, open the confirmation email and click the link, then sign in. Google sign-in skips this step.",
        "You land on Set up your booth. Type your Business name, pick an answer to What do you sell?, then tap Open my booth.",
      ],
    },
    {
      type: "link",
      text: "Sign-up problems? See Troubleshooting",
      href: "/dashboard/help/troubleshooting",
    },

    { type: "heading", level: 2, text: "Your first booth" },
    {
      type: "paragraph",
      text: "A booth is one counter that takes its own orders, with its own menu and QR. Setting up creates your first one for you: it is named after your business, has a few sample items, and starts paused, so nobody can order yet. You land on its QR page.",
    },
    {
      type: "paragraph",
      text: "If you see No booths yet instead, tap Add your first booth. Later booths are added from the Booths page with New booth.",
    },
    {
      type: "steps",
      items: [
        "To change the booth, go to Booths and tap Edit. Customers see the Booth name at the top of the ordering page, and you can add a banner photo.",
        "When you add a booth yourself, leave the Open for orders box ticked to take orders as soon as it is saved, then tap Save booth.",
        "Opening hours that open and close the booth automatically are available on the Pro plan and during an Event Pass.",
      ],
    },
    {
      type: "note",
      text: "Payment and printing sit under More settings when you edit a booth. Both are optional. Payments are covered in the Payments guide and label printing in the Printing guide.",
    },
    {
      type: "link",
      text: "Payments",
      href: "/dashboard/help/payments",
    },
    {
      type: "link",
      text: "Printing",
      href: "/dashboard/help/printing",
    },

    { type: "heading", level: 2, text: "Add your menu" },
    {
      type: "paragraph",
      text: "Change the sample items to your own: go to Booths, tap Edit, then open the Menu card. A booth you add yourself goes straight to its menu page after you save it, and with an empty menu you can tap Start with a sample menu to add Kopi, Teh and Milo in one tap.",
    },
    {
      type: "steps",
      items: [
        "Tap Add item, then fill in the Item name. Price is optional: leave it blank for a booth that only runs a queue.",
        "Repeat for each item. You can also add sections, or import a whole menu from a CSV file.",
        "Tap Save menu. For a new booth this takes you to the booth's QR page.",
      ],
    },
    {
      type: "link",
      text: "Read more in Menu and stock",
      href: "/dashboard/help/menu-and-stock",
    },

    { type: "heading", level: 2, text: "Print or display the QR" },
    {
      type: "paragraph",
      text: "Above the poster, the Go live card ticks off what is ready from your real setup. Tap Open for orders there when your menu is right, then use the card to place a test order.",
    },
    {
      type: "paragraph",
      text: "The QR page shows a poster headed Scan to order, with your booth name, the code, and the link in text for anyone who cannot scan.",
    },
    {
      type: "steps",
      items: [
        "Tap Print to print the poster, or Download PNG to save the code as an image you can share or put on a sign.",
        "Stick it where customers queue, or show it on a screen.",
        "To open this page again later, go to Booths and tap the QR icon on your booth.",
      ],
    },
    {
      type: "note",
      text: "If the booth is paused, the poster warns you that customers cannot order yet. Tap Open for orders on the Go live card, or use Resume booth in the booth editor, before you print.",
    },
    {
      type: "tip",
      text: "If a QR gets copied around and you want old ones to stop working, use Regenerate QR on the same page. The old code stops working.",
    },

    { type: "heading", level: 2, text: "Watch your first order arrive" },
    {
      type: "steps",
      items: [
        "Scan your own QR on a phone and place a test order.",
        "Open your dashboard. The order shows up on the board under Incoming straight away, with no refresh.",
        "A new booth has Hold prep until arrival turned on, so the order waits under Incoming until you tap I'm here, start my order on the phone and confirm. It then moves under Preparing by itself. With the setting off, you tap Start.",
        "Tap Mark ready and it moves under Ready. Tap Complete once it is collected.",
      ],
    },
    {
      type: "tip",
      text: "Cancel your test order from its menu on the board so it does not count as a real sale.",
    },
    {
      type: "link",
      text: "Next: Running a service",
      href: "/dashboard/help/running-a-service",
    },
  ],
};
