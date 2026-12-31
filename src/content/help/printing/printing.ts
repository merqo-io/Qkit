import type { HelpArticle } from "../types";

export const article: HelpArticle = {
  slug: "printing",
  category: "printing",
  title: "Printing",
  summary:
    "Turn on per-item labels and see what the board shows when a label fails.",
  reviewed: "2026-12-31",
  uiLabels: [
    "Print via PrintKit",
    "Printer connected",
    "Printer offline",
    "Printer not checked",
    "Turn on anyway",
    "Open PrintKit",
    "Label did not print",
    "Label not printed yet",
    "Start",
  ],
  covers: [
    "src/app/dashboard/booths/printing-section.tsx",
    "src/app/dashboard/booths/printer-status.tsx",
    "src/app/dashboard/board-printer-chip.tsx",
    "src/app/o/[code]/notify.ts",
    "src/app/api/printkit/print-status/route.ts",
    "src/lib/printkit/client.ts",
    "src/lib/printkit/labels.ts",
    "src/lib/printkit/reconcile.ts",
    "src/lib/ticket.ts",
  ],
  body: [
    {
      type: "paragraph",
      text: "QKit can print one label per item for each order, so a drink or a box carries its own order number and options. The printing itself is handled by PrintKit, a sibling merqo app, where you choose and manage your printer. This guide covers the QKit side.",
    },

    { type: "heading", level: 2, text: "Turn on labels for a booth" },
    {
      type: "steps",
      items: [
        "Go to Booths, tap Edit on your booth and save it first if it is new. A booth must be saved before it can have a printer.",
        "Open the Printing section, turn on Print via PrintKit and tap Save booth.",
        "Open the booth again. The PrintKit link and the status line now appear under the switch.",
        "Tap the link to choose or manage this booth's printer in PrintKit.",
        "Check the status line. It reads Printer connected when the printer is reachable and Printer offline when it is not.",
      ],
    },
    {
      type: "bullets",
      items: [
        "Printing is set per booth. Turn it on for each booth that has a printer.",
        "The order board header shows the printer status too; tap it for details. A 4G printer reads Printer not checked, so check it at the booth.",
        "If you turn it on while the printer is offline, QKit asks first. Turn on anyway keeps the setting and you can sort the printer out later.",
        "If printing is on but no printer is set up yet, the section says so. Orders will not print until you connect one.",
        "The link, the status line and the no-printer warning appear only once the booth is saved with printing on. While printing is off, a saved booth can show a link named Open PrintKit that reaches PrintKit's home page.",
      ],
    },

    { type: "heading", level: 2, text: "What gets printed, and when" },
    {
      type: "bullets",
      items: [
        "One label for every unit of every item, so an order of three coffees prints three labels. Each carries the item name and any option choices.",
        "Labels print only after the order is paid, or, for a booth that takes no payment, once the order is started.",
        "A customer saying they paid does not print anything. You confirm the payment first.",
        "With printing off, new orders wait in Incoming until you tap Start.",
        "Very large orders, over 100 labels, are not printed and show as a failed print.",
        "Very long option choices are shortened on the label and end with an ellipsis. The ticket still shows them in full.",
      ],
    },

    { type: "heading", level: 2, text: "When a label fails" },
    {
      type: "paragraph",
      text: "A ticket whose labels did not print shows Label did not print on it. The order itself is not affected: you can still start it, mark it ready and hand it over.",
    },
    {
      type: "paragraph",
      text: "A ticket can show Label not printed yet while its label is on the way. If it stays that way for a few minutes, keep the board open: QKit checks with PrintKit, and the ticket updates once PrintKit knows the label printed or failed. Otherwise, check the printer.",
    },
    {
      type: "steps",
      items: [
        "Check the printer is switched on, has paper or label stock and is connected. The Printing section shows whether QKit sees it.",
        "Open PrintKit from the Printing section to check the printer there.",
        "Open the ticket's menu and tap Reprint label, or Print label if the order was never sent. If it cannot be sent, QKit says why.",
        "If Reprint label does not bring a label out, open History in PrintKit and reprint it from there.",
        "Label the order by hand if it is already being made.",
      ],
    },

    {
      type: "paragraph",
      text: "Choosing a printer and what it needs to connect are handled in PrintKit, not in QKit.",
    },
    {
      type: "link",
      text: "Printer trouble? See Troubleshooting",
      href: "/dashboard/help/troubleshooting",
    },
  ],
};
