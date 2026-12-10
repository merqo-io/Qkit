import type { BoothHours } from "@/lib/hours";
import { paymentKindOf } from "@/lib/payment-marker";

export type BoothCheckSeverity = "error" | "warn";

export type BoothCheck = {
  id: string;
  severity: BoothCheckSeverity;
  message: string;
};

/** Everything the rules read about one booth, already parsed from its row. */
export type BoothSnapshot = {
  isActive: boolean;
  menuItemCount: number;
  availableItemCount: number;
  hours: BoothHours;
  payment: unknown;
  printEnabled: boolean;
  printkitLocationId: string | null;
  /** Whether the vendor's plan includes the customer TV display and printkit labels. */
  counterOps: boolean;
  /** Entitlement.maxBooths: null means unlimited live booths. */
  maxBooths: number | null;
  /** True when this booth is the vendor's oldest active booth. */
  isOldestActiveBooth: boolean;
  pickupScanEnabled: boolean;
  walkupDefault: boolean;
  readyAutoClearMin: number | null;
};

type Rule = (s: BoothSnapshot) => BoothCheck | null;

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

/**
 * `booths.payment` is read only through `paymentKindOf` (src/lib/payment-marker.ts),
 * and place_order / place_walkup_order read `payment->>'kind'`. A non-null value
 * with no readable kind makes orders start with no payment owed while the
 * dashboard shows a payment setup.
 */
const paymentMarkerUnreadable: Rule = (s) =>
  s.payment !== null &&
  s.payment !== undefined &&
  paymentKindOf(s.payment) === null
    ? {
        id: "payment-marker-unreadable",
        severity: "warn",
        message:
          "Payment is set but its kind is not readable, so orders will not owe payment. Re-save the booth to rewrite the marker.",
      }
    : null;

/**
 * saveBooth calls syncPrintLocation when print_enabled is on, which registers
 * the booth with printkit and stores printkit's id in printkit_location_id
 * (migration 0090). Without it the booth never reached printkit print_locations.
 */
const printNoLocation: Rule = (s) =>
  s.printEnabled && !s.printkitLocationId
    ? {
        id: "print-no-location",
        severity: "error",
        message:
          "Printing is on but the booth has no printkit location id, so tickets cannot reach a printer. Re-save the booth to register it.",
      }
    : null;

/**
 * Printkit labels belong to counterOps (src/lib/counter-ops.ts), and the
 * fire-and-forget notifiers skip vendors without it.
 */
const printNotEntitled: Rule = (s) =>
  s.printEnabled && !s.counterOps
    ? {
        id: "print-not-entitled",
        severity: "warn",
        message:
          "Printing is on but the vendor's plan does not include counter ops, so labels are skipped.",
      }
    : null;

/** get_booth_for_order returns the menu as stored; an empty one gives customers nothing to order. */
const menuEmpty: Rule = (s) =>
  s.isActive && s.menuItemCount === 0
    ? {
        id: "menu-empty",
        severity: "error",
        message: "The booth is active but its menu has no items.",
      }
    : null;

/** place_order rejects items with available=false (migration 0127), so an all-unavailable menu cannot be ordered. */
const menuAllSoldOut: Rule = (s) =>
  s.isActive && s.menuItemCount > 0 && s.availableItemCount === 0
    ? {
        id: "menu-all-sold-out",
        severity: "error",
        message: "The booth is active but every menu item is sold out.",
      }
    : null;

/** isBoothOpen (src/lib/hours.ts): a weekly schedule with every day null is closed at every instant. */
const hoursNeverOpen: Rule = (s) => {
  const hours = s.hours;
  if (!s.isActive || !hours || hours.mode !== "weekly") return null;
  return WEEKDAYS.every((d) => hours.days[d] === null)
    ? {
        id: "hours-never-open",
        severity: "warn",
        message:
          "The booth is active but its weekly hours leave every day closed, so it never accepts orders.",
      }
    : null;
};

/**
 * qkit.booth_servable (migration 0038): without vendor_entitled, only the
 * vendor's oldest active booth is servable; any other active booth is hidden
 * from customers.
 */
const notServable: Rule = (s) =>
  s.isActive && s.maxBooths !== null && !s.isOldestActiveBooth
    ? {
        id: "not-servable",
        severity: "error",
        message:
          "The vendor's plan allows one live booth and this is not their oldest active one, so customers cannot open it.",
      }
    : null;

/** qkit.sweep_stale_orders skips booths with pickup_scan_enabled (migration 0142), so ready_auto_clear_min does nothing for them. */
const pickupAutoClearInert: Rule = (s) =>
  s.pickupScanEnabled && s.readyAutoClearMin !== null
    ? {
        id: "pickup-auto-clear-inert",
        severity: "warn",
        message: `Self-checkout pickup is on, so the vendor's ${s.readyAutoClearMin} minute ready auto-clear never applies to this booth.`,
      }
    : null;

/**
 * Walk-up default means staff key in every order and guests never open a
 * status page (migration 0080), but the pickup QR only shows on that page and
 * pickup booths are never auto-cleared (0142), so ready orders pile up.
 */
const pickupWithWalkup: Rule = (s) =>
  s.pickupScanEnabled && s.walkupDefault
    ? {
        id: "pickup-walkup-no-qr",
        severity: "warn",
        message:
          "Self-checkout pickup is on with walk-up as the default, but walk-up customers have no status page to scan from, so ready orders will not clear on their own.",
      }
    : null;

const RULES: Rule[] = [
  paymentMarkerUnreadable,
  printNoLocation,
  printNotEntitled,
  menuEmpty,
  menuAllSoldOut,
  hoursNeverOpen,
  notServable,
  pickupAutoClearInert,
  pickupWithWalkup,
];

/** Errors first, then warnings, each in rule order. */
export function checkBooth(snapshot: BoothSnapshot): BoothCheck[] {
  const found = RULES.map((rule) => rule(snapshot)).filter(
    (c): c is BoothCheck => c !== null,
  );
  return [
    ...found.filter((c) => c.severity === "error"),
    ...found.filter((c) => c.severity === "warn"),
  ];
}
