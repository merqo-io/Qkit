import type { HelpArticle } from "../types";

export const article: HelpArticle = {
  slug: "menu-and-stock",
  category: "menu-and-stock",
  title: "Menu and stock",
  summary:
    "Set up items, the daily item limit, basket holds and the per-order item limit.",
  reviewed: "2027-01-02",
  uiLabels: [
    "Add item",
    "Add section",
    "Item name",
    "Price",
    "Sold-out limit",
    "Available",
    "Duplicate",
    "Remove",
    "Save menu",
    "Reusable modifier groups",
    "Import CSV",
    "Export CSV",
    "Download template",
    "Daily item limit",
    "Max items per order",
    "Start new service",
    "Sold out",
    "Also in other baskets. Stock is checked when you order.",
    "Discount codes",
    "Codes",
    "Create code",
    "Free item",
    "All booths",
    "New order",
    "Manage stock",
  ],
  covers: [
    "src/app/dashboard/booths/menu-manager.tsx",
    "src/app/dashboard/booths/menu-editor.tsx",
    "src/app/dashboard/booths/modifier-library-section.tsx",
    "src/app/dashboard/booths/menu-item-fields.tsx",
    "src/app/dashboard/booths/booth-form.tsx",
    "src/app/dashboard/booths/actions.ts",
    "src/components/order/menu-item-card.tsx",
    "src/lib/availability.ts",
    "src/lib/popular-items.ts",
    "src/lib/plan.ts",
    "src/app/dashboard/discounts/discount-codes-manager.tsx",
    "src/lib/discount.ts",
  ],
  body: [
    {
      type: "paragraph",
      text: "Your menu is what customers see when they scan your QR. This guide covers adding items, marking them sold out or limiting them, and the three limits that stop a booth taking more than it can serve.",
    },

    { type: "heading", level: 2, text: "Add and edit items" },
    {
      type: "steps",
      items: [
        "Go to Booths, tap Edit on your booth, then find the Menu card near the top, under Name & photo. The row shows how many items you have.",
        "Tap Add item and fill in the Item name. Add a short description if it helps.",
        "Type the Price. It is optional: leave it blank for a booth that only runs a queue.",
        "Repeat for each item, then tap Save menu.",
      ],
    },
    {
      type: "bullets",
      items: [
        "Group items under headings with Add section, and drag items between sections to reorder them.",
        "Once your menu has at least 8 items and 10 orders in the last 30 days, customers see your three best sellers first, under Popular. You have nothing to set up, and a section you name Popular yourself takes its place.",
        "The three-dot menu on an item has Duplicate and Remove. Removing shows an Undo for a moment.",
        "Cost is private. It only feeds your profit stats and customers never see it.",
        "Items can have option choices such as size or toppings, set from the item's Customization area.",
      ],
    },
    { type: "heading", level: 2, text: "Reusable modifier groups" },
    {
      type: "paragraph",
      text: "If many items share the same choices, such as Sugar level, build the group once under Reusable modifier groups on the menu page, then use Add saved group on each item. Edit the group there and every item that uses it updates. Unlink turns an item's copy into its own group, and Save as reusable turns one of an item's groups into a shared one. Deleting a reusable group keeps its choices on the items that used it.",
    },
    {
      type: "note",
      text: "Some plans cap how many items a booth can hold. When you reach the cap, Add item is replaced by an upgrade prompt.",
    },

    { type: "heading", level: 2, text: "Bring in a menu from a spreadsheet" },
    {
      type: "steps",
      items: [
        "On the menu page, tap Download template (it reads Export CSV once you have items) to get a file with the right columns: name, description, price, cost, available.",
        "Fill it in, one row per item.",
        "Tap Import CSV and pick the file. You see a preview of what will be added.",
        "Tap Add to menu, then Save menu.",
      ],
    },

    { type: "heading", level: 2, text: "Mark an item sold out" },
    {
      type: "paragraph",
      text: "There are three ways to stop an item being ordered, and they suit different jobs.",
    },
    {
      type: "bullets",
      items: [
        "Turn off the Available switch on the item, then tap Save menu. Customers still see it, greyed out as Sold out, and cannot order it until you turn it back on. Use this when you have run out for the day. To take an item off the menu completely, open its three-dot menu, tap Remove, then Save menu.",
        "Mid-service, tap New order on the board, then Manage stock, and tap an item to mark it sold out or back in stock. This is also where you find what is sold out now.",
        "Give it a Sold-out limit. Once that many are sold in the current service, customers see Sold out on the item and cannot add it. The count starts again at midnight and when you tap Start new service. Leave the limit blank for unlimited.",
      ],
    },
    {
      type: "note",
      text: "The Sold-out limit is available on the Pro plan and during an Event Pass. On Free the field shows an upgrade prompt.",
    },
    {
      type: "tip",
      text: "Remember to tap Save menu after any change on the menu page. Those changes do not reach customers until you do.",
    },

    { type: "heading", level: 2, text: "Set a daily item limit" },
    {
      type: "paragraph",
      text: "The Daily item limit caps the whole booth, not one item. Ordering stops once the booth has sold that many items in a day. It counts every item, so an order of four counts four.",
    },
    {
      type: "steps",
      items: [
        "Go to Booths and tap Edit on your booth.",
        "Under Limits, type a number in Daily item limit. Leave it blank for no limit.",
        "Tap Save booth.",
      ],
    },
    {
      type: "bullets",
      items: [
        "The count starts again from zero at midnight. The Sold-out limit on each item restarts at the same time.",
        "Some items should not use up the limit, such as a drink you can always pour. On the menu, untick Counts toward booth limit for that item. It then never counts toward the daily limit and can still be ordered when the booth is full. Its own Sold-out limit and the per-order limit still apply. The tick shows once the booth has a daily item limit. If you change the tick during a service, today's count changes straight away, including items already sold, and the board count catches up on the next order or a refresh.",
        "Running a morning and an afternoon service? Tap Start new service to reset the counts yourself, for the daily item limit and every item's Sold-out limit. It sits under Limits, and as a labelled New service button beside the booth on the live board. Orders already placed are not changed.",
        "The daily item limit is available on the Pro plan and during an Event Pass. If you already set one and your plan has since changed, it is kept but not applied, and applies again when Pro or an Event Pass is active. You can see it and remove it, but not change it.",
      ],
    },
    {
      type: "link",
      text: "Restarting a service in Running a service",
      href: "/dashboard/help/running-a-service",
    },

    { type: "heading", level: 2, text: "Limit items per order" },
    {
      type: "paragraph",
      text: "Max items per order stops one customer taking the whole tray.",
    },
    {
      type: "steps",
      items: [
        "Edit your booth and find Max items per order under Limits.",
        "Type the most items one order may carry, or leave it blank for no limit.",
        "Tap Save booth.",
      ],
    },
    {
      type: "paragraph",
      text: "Customers who go over see a message saying how many items your booth takes per order. This limit works on every plan. Orders you key in yourself on the board are not limited.",
    },
    {
      type: "paragraph",
      text: "To require a minimum of one item, such as 2 skewers, set Minimum per order on that item (2 to 20). Customers start at the minimum and cannot order fewer. It cannot be more than the item's Sold-out limit or the Max items per order.",
    },

    { type: "heading", level: 2, text: "Discount codes" },
    {
      type: "paragraph",
      text: "Open Codes from the dashboard menu to make discount codes customers type at checkout. Codes need the Pro plan or a running Event Pass.",
    },
    {
      type: "steps",
      items: [
        "Type a Code, then pick the type: % off, $ off or Free item.",
        "For % off and $ off, enter the amount. Leave Booth on All booths, or pick one booth to limit the code to it.",
        "For Free item, pick the Booth and then the Free item. The item must be on that booth's menu and have a price.",
        "Optionally set a last day and a total number of uses, then tap Create code.",
      ],
    },
    {
      type: "bullets",
      items: [
        "A Free item code takes one unit of that item off the order, at its base price. Priced options on the item are still charged. It only works while the item is in the customer's basket, and the discount disappears if they remove it.",
        "The board and the customer's status page show the discount as Free: followed by the item name.",
        "A code's booth and item cannot be changed after it is created. Create a new code instead.",
        "Walk-up orders take codes too: type it under Discount code (optional) in the New order window.",
      ],
    },

    { type: "heading", level: 2, text: "What are basket holds?" },
    {
      type: "paragraph",
      text: "When stock is limited, items in a customer's basket are held for them for a few minutes, so two people do not both pay for the last portion. Holds apply only when you have a Sold-out limit or a daily item limit.",
    },
    {
      type: "bullets",
      items: [
        "A customer sees a note under an item reading Also in other baskets. Stock is checked when you order, when other baskets are holding some of what is left.",
        "If the last ones are in someone else's basket, the customer is asked to try again in a few minutes. If that person does not order, the stock comes back.",
        "A hold is a courtesy. The real check happens when the order is placed, so a customer may still be told an item sold out at the last step.",
      ],
    },
    {
      type: "tip",
      text: "You do not need to manage holds. If a customer reports an item showing as unavailable that you know is in stock, ask them to try again in a few minutes.",
    },
    {
      type: "link",
      text: "Customer sees an error? See Troubleshooting",
      href: "/dashboard/help/troubleshooting",
    },
  ],
};
