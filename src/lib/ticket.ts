import type { OrderStatus, PaymentStatus } from "./types";

/**
 * What the order ticket prints for one selected option: the vendor's own short
 * code when they have set one ("LS" for "Less sugar"), otherwise the choice as
 * written.
 *
 * Codes are the vendor's shorthand, never derived automatically. An initial
 * taken from the label collides too easily ("Soy" and "Skim", "Hot" and "Half
 * sugar") and a wrong drink costs more than the space saved, so an unset code
 * falls back to the full choice rather than a guess.
 */
export type OptionCodes = Record<string, string>;

const KEY_SEPARATOR = "\u0000";

/** Longest short code a choice may carry. Past this it is no longer short. */
export const OPTION_CODE_MAX = 6;

export function optionCodeKey(
  menuItemId: string,
  group: string,
  choice: string,
): string {
  return [menuItemId, group, choice].join(KEY_SEPARATOR);
}

type MenuItemForCodes = {
  id: string;
  option_groups?:
    | {
        label: string;
        choices: { label: string; code?: string | null }[];
      }[]
    | null;
};

/**
 * Every short code in a booth's menu, keyed by item, group and choice label.
 * Keyed on labels because an order stores the labels the customer picked, not
 * choice ids, and on the item because two items can reuse a group name with
 * different shorthand.
 */
export function buildOptionCodes(menuItems: MenuItemForCodes[]): OptionCodes {
  const codes: OptionCodes = {};
  for (const item of menuItems) {
    for (const group of item.option_groups ?? []) {
      for (const choice of group.choices) {
        const code = choice.code?.trim();
        if (code)
          codes[optionCodeKey(item.id, group.label, choice.label)] = code;
      }
    }
  }
  return codes;
}

type TicketItem = {
  menuItemId: string;
  options?: { group: string; choice: string }[] | null;
};

/**
 * The options of one ordered item as the ticket shows them, in order. When two
 * of them would print the same text ("Normal" sugar and "Normal" ice), each is
 * prefixed with its group so staff are never left guessing which is which.
 */
export function ticketOptions(
  item: TicketItem,
  codes: OptionCodes = {},
): string[] {
  const options = item.options ?? [];
  const shown = options.map(
    (o) => codes[optionCodeKey(item.menuItemId, o.group, o.choice)] ?? o.choice,
  );
  const seen = new Map<string, number>();
  for (const text of shown) seen.set(text, (seen.get(text) ?? 0) + 1);
  return options.map((o, i) =>
    (seen.get(shown[i]) ?? 0) > 1 ? `${o.group} ${shown[i]}` : shown[i],
  );
}

/**
 * A starting point for a choice's short code, offered as the field's
 * placeholder and never applied by itself: the initial of each word, with a
 * number kept whole ("Less sugar" gives "LS", "25 percent" gives "25").
 */
export function suggestOptionCode(label: string): string {
  const words = label.match(/[\p{L}\p{N}]+/gu) ?? [];
  const numeric = words.find((w) => /^\p{N}+$/u.test(w));
  if (numeric) return numeric.slice(0, OPTION_CODE_MAX);
  return words
    .map((w) => w[0].toUpperCase())
    .join("")
    .slice(0, OPTION_CODE_MAX);
}

/**
 * How long a label may sit queued before the board warns. printkit only reports
 * a print Failed after its 30 minute pickup timeout, and the Ready auto-clear
 * usually completes the order first, so the failed warning would never show.
 * A healthy printer picks a job up within seconds; 2 minutes is clearly stuck.
 */
export const PRINT_STUCK_MS = 2 * 60_000;

export type TicketAttention = {
  kind:
    | "payment_claimed"
    | "print_failed"
    | "print_stuck"
    | "ready_too_long"
    | "overtaken"
    | "unpaid";
  /** Band headline. */
  label: string;
  /** Band subline: what to do about it. */
  detail?: string;
  /** Blue is money, amber a heads-up, red a problem. */
  tone: "money" | "heads_up" | "problem";
};

/**
 * The one thing on a ticket that needs a second look, or null. A ticket used to
 * stack a badge for each of these, and at a counter that reads as noise: five
 * small pills are five things to parse before finding the drink. Ranked so the
 * slot always carries whichever costs the most if missed: money to check, a
 * cup with no label, a label still queued, food going cold, an order nobody
 * marked, then a payment not made yet.
 */
export function ticketAttention({
  status,
  paymentStatus,
  printStatus,
  printStatusUpdatedAt,
  nowMs,
  overtaken,
  readyAt = null,
  readyStaleMin = 10,
}: {
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  printStatus: string | null;
  printStatusUpdatedAt: string | null;
  nowMs: number | null;
  overtaken: boolean;
  readyAt?: string | null;
  /** Minutes a Ready order may wait for its customer before the board says so. */
  readyStaleMin?: number;
}): TicketAttention | null {
  if (status === "completed" || status === "cancelled") return null;
  if (paymentStatus === "claimed")
    return {
      kind: "payment_claimed",
      label: "Says paid",
      detail: "Check the payment",
      tone: "money",
    };
  if (printStatus === "failed")
    return {
      kind: "print_failed",
      label: "Label did not print",
      detail: "Tap to reprint",
      tone: "problem",
    };
  if (
    printStatus === "queued" &&
    nowMs !== null &&
    printStatusUpdatedAt !== null &&
    nowMs - Date.parse(printStatusUpdatedAt) > PRINT_STUCK_MS
  )
    return {
      kind: "print_stuck",
      label: "Label not printed yet",
      tone: "heads_up",
    };
  const readyMins = readyAgeMinutes(status, readyAt, nowMs);
  if (readyMins !== null && readyMins >= readyStaleMin)
    return {
      kind: "ready_too_long",
      label: `Ready ${readyMins}m, not collected`,
      tone: "heads_up",
    };
  if (overtaken)
    return {
      kind: "overtaken",
      label: "Missed this one?",
      detail: "A later order is done",
      tone: "heads_up",
    };
  if (paymentStatus === "pending")
    return { kind: "unpaid", label: "Not paid yet", tone: "money" };
  return null;
}

/** Whole minutes a Ready order has waited since it became ready, else null. */
export function readyAgeMinutes(
  status: OrderStatus,
  readyAt: string | null | undefined,
  nowMs: number | null,
): number | null {
  if (status !== "ready" || !readyAt || nowMs === null) return null;
  return Math.max(0, Math.floor((nowMs - Date.parse(readyAt)) / 60_000));
}
