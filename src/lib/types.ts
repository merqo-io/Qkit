import type { AccountTables } from "@/lib/db-types/account-tables";
import type { DbFunctions } from "@/lib/db-types/functions";
import type { OrderTables } from "@/lib/db-types/order-tables";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

// Why an order was cancelled (orders.cancel_reason, migration 0143). null on
// rows cancelled before the column existed and on every non-cancelled order.
export type CancelReason = "vendor" | "no_show" | "expired" | "unpaid";

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "ready"
  | "completed"
  | "cancelled";

// "qr" = customer-placed via their own device; "walkup" = staff-entered from
// the dashboard on behalf of a counter customer. Defaults to "qr" at the DB
// level (migration 0060) — every pre-existing order was.
export type OrderSource = "qr" | "walkup";

export type SoundId =
  | "chime"
  | "bell"
  | "ding"
  | "horn"
  | "triple"
  | "pager"
  | "queue_call"
  | "alarm"
  | "none";

// Vendor live-order-board preferences (qkit.vendors.board_settings jsonb).
// Defaults here must match the column default in migration 0050
// (undo_seconds added + backfilled in migration 0059; daily_order_number_reset
// + default_prep_minutes added + backfilled in migration 0062;
// daily_order_number_reset flipped true, vendor-wide, in migration 0067;
// show_wait_estimate added + backfilled true in migration 0068).
// Map of dashboard tourId -> ISO timestamp first seen, one entry per page's
// own tour (see @merqo/ui's DashboardTours). Replaces the single-tour
// tour_seen_at column (migration 0023), retired by migration 0092.
export type ToursSeen = Record<string, string>;

// Falls back to this until migration 0092 (tours_seen column) has been
// applied to the environment's DB — same deploy/migrate skew rationale as
// DEFAULT_BOARD_SETTINGS below.
export const DEFAULT_TOURS_SEEN: ToursSeen = {};

export type BoardSettings = {
  // Amber threshold, minutes since order created.
  aging_min: number;
  // Red threshold, minutes; must be > aging_min.
  overdue_min: number;
  sound_id: SoundId;
  desktop_notify: boolean;
  // How long OrderCard's advance-undo affordance (Mark Ready/Mark Picked
  // Up) stays live before finalizing — see order-card.tsx's UNDO_MS.
  undo_seconds: number;
  // Display-only: the board and the customer status page show each order's
  // position among today's orders (1, 2, 3…) instead of its real, permanent
  // order_number. That real number never changes — see
  // src/lib/orders.ts#displayOrderNumber.
  daily_order_number_reset: boolean;
  // false = the status page always shows a queue-position label, never a
  // minute guess — the "orders ahead of you" line itself is unaffected,
  // only the numeric estimate layered on top of it. See pollOrder in
  // status-actions.ts. Default true.
  show_wait_estimate: boolean;
  // Vendor-set fallback prep time (minutes) for the customer wait estimate,
  // used only when there isn't enough of today's order history yet to
  // compute one from real data (see estimateWaitSeconds in @/lib/stats).
  // null = no fallback configured; the page shows queue position instead.
  default_prep_minutes: number | null;
  // Minutes a 'ready' order can sit uncollected before it auto-flips to
  // 'completed' (sweepReadyOrders, order-sweep-actions.ts). null disables the
  // sweep. Default 3 — see migration 0065.
  ready_auto_clear_min: number | null;
  // Minutes a pending pay-at-counter QR order can wait unaccepted before the
  // sweep cancels it as 'expired' (migration 0143). null disables expiry.
  // Default 30; valid range 5-240. Optional so rows and fixtures that predate
  // the key read as the default instead of failing to typecheck.
  pending_expire_min?: number | null;
  // Vendor-side opt-out for the customer Telegram "order ready" ping
  // (advanceOrder's ready transition, see customerNotifyEnabled in
  // order-action-helpers.ts) — a brand-preference switch layered on top of the
  // customer's own consent (merqo's, untouched by this). Default true: the
  // customer already asked for this by connecting.
  customer_telegram_notify_enabled: boolean;
  // Blue border on open orders that are not paid yet. Default true; the
  // says-paid wash is not governed by this.
  show_unpaid_border: boolean;
  // Separate Ready column on the board. Default false: ready orders sit at the
  // bottom of Preparing until picked up.
  show_ready_column: boolean;
  // Customer first name under each number on the public queue screen.
  // Default false: that screen is readable by anyone near the booth.
  show_customer_name_on_display: boolean;
};

// Falls back to this until migration 0050 (board_settings column) has been
// applied to the environment's DB — app deploy and DB migration aren't
// atomic, so a vendor row can briefly lack the column (or a key added to it
// later, e.g. undo_seconds pre-0059) even though this type says it's required.
export const DEFAULT_BOARD_SETTINGS: BoardSettings = {
  aging_min: 5,
  overdue_min: 10,
  sound_id: "chime",
  desktop_notify: false,
  daily_order_number_reset: true,
  show_wait_estimate: true,
  default_prep_minutes: null,
  undo_seconds: 4,
  ready_auto_clear_min: 3,
  pending_expire_min: 30,
  customer_telegram_notify_enabled: true,
  show_unpaid_border: true,
  show_ready_column: false,
  show_customer_name_on_display: false,
};

export type PaymentStatus =
  | "not_required"
  | "pending"
  | "claimed"
  | "confirmed";

export type PrintStatus =
  | "not_required"
  | "queued"
  | "sent"
  | "printed"
  | "failed";

// The kind stored in booths.payment (JSONB, a `{kind}` marker) and mirrored
// on orders.payment_method_kind. The payment details live in paykit.
export type PaymentKind = "pointer" | "paynow";

// How a booth that holds prep until arrival is told the customer is there.
export const ARRIVAL_CONFIRM_METHODS = ["tap", "qr_scan"] as const;
export type ArrivalConfirmMethod = (typeof ARRIVAL_CONFIRM_METHODS)[number];

// Vendor/booth social + website links (qkit.vendors.social_links,
// qkit.booths.social_links jsonb). All fields optional; an absent/empty
// object means "nothing set".
export type SocialLinks = {
  website?: string;
  instagram?: string;
  facebook?: string;
  tiktok?: string;
};

// Mirrors ALLERGEN_TAGS in src/lib/schemas.ts.
type AllergenTag =
  | "dairy"
  | "nuts"
  | "gluten"
  | "soy"
  | "egg"
  | "caffeine"
  | "crustaceans"
  | "fish"
  | "peanuts"
  | "celery"
  | "mustard"
  | "sesame"
  | "sulphites"
  | "lupin"
  | "molluscs";

export type OptionChoice = {
  id: string;
  label: string;
  // Additive only — a selected choice adds cost, never reduces it. Never
  // trusted from the client; place_order re-derives from the stored menu.
  price_delta_cents?: number;
  // Vendor's extra unit cost for this choice. Never shown to customers.
  cost_delta_cents?: number;
  // Only tag an allergen that actually varies by choice (e.g. "Regular Milk"
  // -> ["dairy"], "Oat Milk" -> []) — see MenuItem.allergens for the
  // fixed-ingredient half of this model.
  allergens?: AllergenTag[];
  // The vendor's own shorthand for this choice on the order ticket ("LS" for
  // "Less sugar"). A choice without one prints in full.
  code?: string;
};
export type OptionGroup = {
  id: string;
  label: string;
  // false/undefined = single-select (radio, exactly one); true = multi-select
  // (checkbox, zero or more). A multi group emits several SelectedOption rows.
  multiple?: boolean;
  choices: OptionChoice[];
  // Id of the booth library entry (`booths.modifier_groups`) this inline group
  // is a full copy of. Unset = item-only. Orders still read the inline copy.
  shared_id?: string;
};
export type SelectedOption = { group: string; choice: string };

// One ordered menu section (`booths.menu_categories`). Stable `id` so
// renaming a section never requires rewriting every item that references it.
export type MenuCategory = { id: string; label: string };

export type MenuItem = {
  id: string;
  name: string;
  description: string;
  price_cents?: number;
  // Vendor's unit cost (optional). Drives margin/profit stats. Never shown to
  // customers — server strips it from the public booth read.
  cost_cents?: number;
  image_url?: string | null;
  available: boolean;
  option_groups?: OptionGroup[];
  // Id of an entry in the booth's menu_categories list. Unset/unmatched
  // falls into the "Other" bucket, always rendered last.
  category?: string | null;
  // Optional sold-out cap (Pro). null/absent = unlimited. Remaining is computed
  // live from non-cancelled orders (see booth_remaining_stock) — not decremented.
  stock?: number | null;
  // true = does not use up the booth's daily limit (booths.daily_cup_cap).
  // Absent or false counts, so existing menus are unchanged.
  excludeFromBoothLimit?: boolean;
  // Fewest of this item one customer order may carry (2 or more). Absent = none.
  minOrderQty?: number;
  // Only fixed/inherent allergens that no customization changes — see
  // OptionChoice.allergens for anything that varies by choice.
  allergens?: AllergenTag[];
};

export type CartItem = {
  menuItemId: string;
  name: string;
  price_cents?: number;
  quantity: number;
  options?: SelectedOption[];
};

export type OrderItem = {
  menuItemId: string;
  name: string;
  price_cents?: number;
  // Snapshotted at order time so historical profit is immune to later cost edits.
  cost_cents?: number;
  quantity: number;
  options?: SelectedOption[];
};

export interface Database {
  qkit: {
    Tables: AccountTables & OrderTables;
    Views: {
      [_ in never]: never;
    };
    Functions: DbFunctions;
    Enums: {
      order_status: OrderStatus;
      payment_status: PaymentStatus;
      print_status: PrintStatus;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}

// showcase_on_landing is admin-only and read by the admin portal alone, so the
// vendor-facing shape leaves it out and the vendor selects need not list it.
export type Vendor = Omit<
  Database["qkit"]["Tables"]["vendors"]["Row"],
  "showcase_on_landing"
>;
export type Order = Database["qkit"]["Tables"]["orders"]["Row"];
// The vendor board's shape of an order — access_token is the customer's own
// status-page bearer secret, which the board never reads (least privilege).
export type BoardOrder = Omit<Order, "access_token">;
export type PlatformSettings =
  Database["qkit"]["Tables"]["platform_settings"]["Row"];
