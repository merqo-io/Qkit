import type { HelpArticle } from "../types";

export const article: HelpArticle = {
  slug: "plans",
  category: "plans",
  title: "Plans",
  summary: "What Free and Pro include and what Over plan limit means.",
  reviewed: "2026-12-24",
  uiLabels: ["Event pass", "Over plan limit", "New booth"],
  covers: [
    "src/lib/plan.ts",
    "src/lib/booth/access.ts",
    "src/app/dashboard/plan/page.tsx",
    "src/app/dashboard/booths/page.tsx",
    "src/app/dashboard/booths/booth-list.tsx",
    "src/app/dashboard/booths/working-hours-editor.tsx",
    "src/app/dashboard/booths/menu-editor.tsx",
    "src/app/dashboard/booths/option-groups-editor.tsx",
    "src/app/dashboard/insights/overview-data.tsx",
    "src/app/dashboard/insights/page.tsx",
  ],
  body: [
    {
      type: "paragraph",
      text: "QKit has two plans, Free and Pro, plus an optional Event Pass for up to 3 consecutive days. Try Pro free for 30 days, starting at your first order. Your current plan is shown at the top of the Plan page. This guide lists what each one allows, and what happens to your booths when your plan changes.",
    },

    { type: "heading", level: 2, text: "What each plan includes" },
    {
      type: "bullets",
      items: [
        "Free (S$0): the whole order flow, including order-ready alerts, one booth, up to 6 menu items, up to 3 option groups on an item, and stats and completed orders for today and yesterday (Singapore time). Free never blocks a sale.",
        "Pro (S$19.90 a month or S$199 a year, covering QKit, PrintKit and PayKit): unlimited items and customization, extra booths, opening hours, sold-out stock limits, daily item limits, order labels, the customer queue display on the TV and 90 days of Insights history. Founders pay S$14.90 a month or S$149 a year while they stay subscribed.",
        "Event Pass (flat S$14 per event): up to 3 consecutive days of the Pro plan's features, bought before the event starts, with stats from the day it starts. The Plan page shows the countdown.",
      ],
    },
    {
      type: "paragraph",
      text: "Some things work on every plan: taking payment through PayKit, Telegram alerts, order-ready alerts for customers, walk-up entry, and the Max items per order limit. The TV queue screen and order labels need the Pro plan or a running Event Pass.",
    },
    {
      type: "note",
      text: "Plans are managed in your merqo account, not in QKit. The Plan page shows your current plan and what each plan includes, and links to your merqo account.",
    },

    { type: "heading", level: 2, text: "Where you meet a limit" },
    {
      type: "bullets",
      items: [
        "Menu items: on Free, Add item is replaced by a lock that links to the Plan page once you have 6 items.",
        "Option groups: on Free, an item can carry 3 groups of choices such as size or toppings.",
        "Opening hours: Free shows a locked card instead of the hours editor. You open and pause by hand. Pro and an Event Pass can set hours so ordering stops automatically.",
        "Sold-out limit and Daily item limit: locked on Free, with a lock that links to the Plan page in place of the field.",
        "Insights: Free shows today and yesterday (Singapore time) on both the Overview and History tabs. Older orders are kept, not deleted, and show on Pro. Pro lists every day out from the last 90 days in the date picker.",
        "Powered by merqo: on Free, the customer order and status pages show a small Powered by merqo line. It is not shown on Pro or a running Event Pass.",
      ],
    },

    { type: "heading", level: 2, text: "Over plan limit" },
    {
      type: "paragraph",
      text: "On Free you can serve one booth at a time. If you have more than one active booth, for example after an Event Pass ends, the oldest active booth keeps serving and the others show Over plan limit on the Booths page.",
    },
    {
      type: "bullets",
      items: [
        "An Over plan limit booth still exists and you can edit it, but customers cannot order from it.",
        "This is different from Paused, which is the switch you turn yourself. Paused booths come back when you open them.",
        "Moving to the Pro plan or starting an Event Pass serves every active booth again. Nothing is deleted or reset.",
        "On Free, New booth is replaced by Your plan includes 1 booth, a button that links to the Plan page, once you already have a booth, counting any that are over the limit.",
      ],
    },
    {
      type: "tip",
      text: "Before an Event Pass ends, pause the booths you will not need, so you choose which one stays open instead of the oldest one winning.",
    },
    {
      type: "paragraph",
      text: "A daily item limit or other cap you set on Pro or an Event Pass is kept when it ends, but only enforced while Pro or an Event Pass is active. You can see it and remove it, but not change it.",
    },
    {
      type: "link",
      text: "Limits in Menu and stock",
      href: "/dashboard/help/menu-and-stock",
    },
  ],
};
