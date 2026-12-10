import { z } from "zod";
import { orderPath } from "@/lib/booth/code";
import { parseBoothHours } from "@/lib/schemas";
import type { BoothHours } from "@/lib/hours";
import { paymentKindOf } from "@/lib/payment-marker";
import { TIER_LABEL, type Entitlement } from "@/lib/plan";
import { DEFAULT_BOARD_SETTINGS, type BoardSettings } from "@/lib/types";
import { WEEKDAY_LABELS, WEEKDAY_ORDER } from "@/lib/tz";
import {
  checkBooth,
  type BoothCheck,
  type BoothSnapshot,
} from "./booth-checks";

/** The booths columns the inspector reads; JSON columns stay unknown and are parsed here. */
export type InspectedBoothRow = {
  id: string;
  vendor_id: string;
  name: string;
  short_code: string;
  is_active: boolean;
  created_at: string;
  hours: unknown;
  menu_items: unknown;
  payment: unknown;
  paykit_booking_id: string | null;
  print_enabled: boolean;
  printkit_location_id: string | null;
  pickup_scan_enabled: boolean;
  walkup_default: boolean;
  requires_arrival_confirm: boolean;
  daily_cup_cap: number | null;
  max_items_per_order: number | null;
};

export type SiblingBooth = {
  id: string;
  created_at: string;
  is_active: boolean;
};

export type InspectorEntitlement = Pick<
  Entitlement,
  | "tier"
  | "founder"
  | "counterOps"
  | "maxBooths"
  | "stockCaps"
  | "discountCodes"
  | "autoCloseHours"
>;

export type InspectInput = {
  booth: InspectedBoothRow;
  /** Every booth the vendor owns, including this one. */
  siblings: SiblingBooth[];
  boardSettings: unknown;
  entitlement: InspectorEntitlement;
};

export type InspectorRow = { label: string; value: string };
export type InspectorSection = { title: string; rows: InspectorRow[] };

export type MenuSummary = {
  itemCount: number;
  soldOutCount: number;
  availableCount: number;
  withOptionGroups: number;
};

const menuItemsSchema = z.array(
  z
    .object({
      available: z.boolean().optional(),
      option_groups: z.array(z.unknown()).optional(),
    })
    .passthrough(),
);

/** Counts items, treating an unreadable menu as empty. available=false means sold out (migration 0127). */
export function summarizeMenu(menuItems: unknown): MenuSummary {
  const parsed = menuItemsSchema.safeParse(menuItems);
  const items = parsed.success ? parsed.data : [];
  const soldOutCount = items.filter((i) => i.available === false).length;
  return {
    itemCount: items.length,
    soldOutCount,
    availableCount: items.length - soldOutCount,
    withOptionGroups: items.filter((i) => (i.option_groups?.length ?? 0) > 0)
      .length,
  };
}

/** Stored board settings over the defaults; a malformed value falls back to the defaults. */
export function readBoardSettings(raw: unknown): BoardSettings {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return DEFAULT_BOARD_SETTINGS;
  }
  return { ...DEFAULT_BOARD_SETTINGS, ...(raw as Partial<BoardSettings>) };
}

/** The vendor's oldest active booth, the one booth_servable keeps live on a capped plan. */
export function oldestActiveBoothId(booths: SiblingBooth[]): string | null {
  const active = booths
    .filter((b) => b.is_active)
    .sort((a, b) =>
      a.created_at === b.created_at
        ? a.id.localeCompare(b.id)
        : a.created_at.localeCompare(b.created_at),
    );
  return active[0]?.id ?? null;
}

export function buildBoothSnapshot(input: InspectInput): BoothSnapshot {
  const { booth, siblings, boardSettings, entitlement } = input;
  const menu = summarizeMenu(booth.menu_items);
  return {
    isActive: booth.is_active,
    menuItemCount: menu.itemCount,
    availableItemCount: menu.availableCount,
    hours: parseBoothHours(booth.hours),
    payment: booth.payment,
    printEnabled: booth.print_enabled,
    printkitLocationId: booth.printkit_location_id,
    counterOps: entitlement.counterOps,
    maxBooths: entitlement.maxBooths,
    isOldestActiveBooth: oldestActiveBoothId(siblings) === booth.id,
    pickupScanEnabled: booth.pickup_scan_enabled,
    walkupDefault: booth.walkup_default,
    readyAutoClearMin: readBoardSettings(boardSettings).ready_auto_clear_min,
  };
}

/** Checks for one booth; the vendor page uses this to badge each row. */
export function checksForBooth(input: InspectInput): BoothCheck[] {
  return checkBooth(buildBoothSnapshot(input));
}

export function describeHours(hours: BoothHours): string[] {
  if (!hours) return ["No hours set (open whenever active)"];
  if (hours.mode === "daily") return [`Daily ${hours.open} to ${hours.close}`];
  return WEEKDAY_ORDER.map((day) => {
    const win = hours.days[day];
    const span = win ? `${win.open} to ${win.close}` : "closed";
    return `${WEEKDAY_LABELS[day]} ${span}`;
  });
}

const onOff = (v: boolean) => (v ? "On" : "Off");
const minutes = (v: number | null | undefined) =>
  v === null || v === undefined ? "Off" : `${v} min`;

export type BoothInspection = {
  checks: BoothCheck[];
  sections: InspectorSection[];
};

type Ctx = {
  booth: InspectedBoothRow;
  entitlement: InspectorEntitlement;
  board: BoardSettings;
  menu: MenuSummary;
};

const limit = (v: number | null) => (v === null ? "None" : String(v));

function identityAndMenu({ booth, menu }: Ctx): InspectorSection[] {
  return [
    {
      title: "Identity",
      rows: [
        { label: "Name", value: booth.name },
        { label: "Status", value: booth.is_active ? "Active" : "Paused" },
        { label: "Order link", value: orderPath(booth.short_code) },
        { label: "Created", value: booth.created_at.slice(0, 10) },
      ],
    },
    {
      title: "Hours",
      rows: describeHours(parseBoothHours(booth.hours)).map((value) => ({
        label: "Schedule",
        value,
      })),
    },
    {
      title: "Menu",
      rows: [
        { label: "Items", value: String(menu.itemCount) },
        { label: "Sold out", value: String(menu.soldOutCount) },
        { label: "With option groups", value: String(menu.withOptionGroups) },
        { label: "Daily limit", value: limit(booth.daily_cup_cap) },
        {
          label: "Max items per order",
          value: limit(booth.max_items_per_order),
        },
      ],
    },
  ];
}

function paymentAndMode({ booth, board }: Ctx): InspectorSection[] {
  const autoClear = minutes(board.ready_auto_clear_min);
  return [
    {
      title: "Payment",
      rows: [
        {
          label: "Marker kind",
          value: paymentKindOf(booth.payment) ?? "None",
        },
        {
          label: "Paykit booking id",
          value: booth.paykit_booking_id ?? "None",
        },
      ],
    },
    {
      title: "Ordering mode",
      rows: [
        {
          label: "Self-checkout pickup",
          value: onOff(booth.pickup_scan_enabled),
        },
        { label: "Walk-up is the default", value: onOff(booth.walkup_default) },
        {
          label: "Hold prep until arrival",
          value: onOff(booth.requires_arrival_confirm),
        },
        {
          label: "Ready auto-clear",
          value: booth.pickup_scan_enabled
            ? `${autoClear} (skipped for pickup booths)`
            : autoClear,
        },
        {
          label: "Pending order expiry",
          value: minutes(board.pending_expire_min ?? null),
        },
      ],
    },
  ];
}

function boardPrintTelegram({ booth, board }: Ctx): InspectorSection[] {
  return [
    {
      title: "Board settings (vendor-wide)",
      rows: [
        {
          label: "Daily order number reset",
          value: onOff(board.daily_order_number_reset),
        },
        { label: "Ready column", value: onOff(board.show_ready_column) },
        { label: "Unpaid border", value: onOff(board.show_unpaid_border) },
        { label: "Wait estimate", value: onOff(board.show_wait_estimate) },
        {
          label: "Customer name on display",
          value: onOff(board.show_customer_name_on_display),
        },
        {
          label: "Aging / overdue",
          value: `${board.aging_min} / ${board.overdue_min} min`,
        },
      ],
    },
    {
      title: "Printing",
      rows: [
        { label: "Print enabled", value: onOff(booth.print_enabled) },
        {
          label: "Printkit location id",
          value: booth.printkit_location_id ?? "None",
        },
      ],
    },
    {
      title: "Telegram",
      rows: [
        {
          label: "Ready alerts to customers",
          value: onOff(board.customer_telegram_notify_enabled),
        },
      ],
    },
  ];
}

function entitlementSection({ entitlement }: Ctx): InspectorSection {
  return {
    title: "Entitlements",
    rows: [
      { label: "Tier", value: TIER_LABEL[entitlement.tier] },
      { label: "Founder", value: onOff(entitlement.founder) },
      {
        label: "Max live booths",
        value:
          entitlement.maxBooths === null
            ? "Unlimited"
            : String(entitlement.maxBooths),
      },
      {
        label: "Counter ops (TV, printing)",
        value: onOff(entitlement.counterOps),
      },
      { label: "Stock caps", value: onOff(entitlement.stockCaps) },
      { label: "Discount codes", value: onOff(entitlement.discountCodes) },
      { label: "Auto-close hours", value: onOff(entitlement.autoCloseHours) },
    ],
  };
}

export function inspectBooth(
  input: InspectInput & { lastOrderAt: string | null; ordersToday: number },
): BoothInspection {
  const ctx: Ctx = {
    booth: input.booth,
    entitlement: input.entitlement,
    board: readBoardSettings(input.boardSettings),
    menu: summarizeMenu(input.booth.menu_items),
  };
  const lastOrder = input.lastOrderAt
    ? input.lastOrderAt.slice(0, 16).replace("T", " ")
    : "None";
  return {
    checks: checksForBooth(input),
    sections: [
      ...identityAndMenu(ctx),
      ...paymentAndMode(ctx),
      ...boardPrintTelegram(ctx),
      entitlementSection(ctx),
      {
        title: "Activity",
        rows: [
          { label: "Orders today (SGT)", value: String(input.ordersToday) },
          { label: "Last order", value: lastOrder },
        ],
      },
    ],
  };
}
