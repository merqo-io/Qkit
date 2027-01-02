import { formatTime } from "@merqo/ui";
import type {
  CancelReason,
  OrderStatus,
  ArrivalConfirmMethod,
} from "@/lib/types";

// What the page says at each status: a headline naming where things stand, and
// one line of what to do about it. Written as the stall talking ("we're making
// it"), not as a system reporting a field, and never more than the customer
// can act on right now.
const STATUS_COPY: Record<OrderStatus, { headline: string; detail: string }> = {
  pending: {
    headline: "We've got your order",
    detail: "The booth will start on it shortly.",
  },
  confirmed: {
    headline: "We've got your order",
    detail: "The booth will start on it shortly.",
  },
  preparing: {
    headline: "We're making it now",
    detail: "Stay close. This page turns to Ready the moment it is.",
  },
  // No order number here: it is already the biggest thing above this line.
  ready: {
    headline: "It's ready",
    detail: "Come to the counter to collect it.",
  },
  completed: {
    headline: "Collected. Enjoy!",
    detail: "Thanks for ordering.",
  },
  cancelled: {
    headline: "This order was cancelled",
    detail: "The booth will not be making it.",
  },
};

// Why the order was cancelled, when the stall's board recorded one. A plain
// vendor cancel (or an older row with no reason) keeps the generic copy.
const CANCEL_REASON_COPY: Partial<
  Record<CancelReason, { headline: string; detail: string }>
> = {
  expired: {
    headline: "This order was not accepted in time",
    detail: "Please order again, or ask at the counter.",
  },
  no_show: {
    headline: "This order was marked not collected",
    detail: "Ask at the counter if you still want it.",
  },
  unpaid: {
    headline: "Payment was not completed",
    detail: "Please order again, or ask at the counter.",
  },
};

// A cancelled order the customer says they paid for: the one thing they need
// is how to get their money back, and qkit never holds it.
export const CANCELLED_AFTER_PAYMENT_DETAIL =
  "If you already paid, show this page to the booth for a refund.";

// An arrival booth does not start an order until its payment is verified, so
// this stands where the "I'm here" button will be. The action refuses with the
// same words.
export const ARRIVAL_AFTER_PAYMENT =
  'The booth is checking your payment. You can tap "I\'m here" after that.';

// The same wait on a booth that checks arrival by its counter scan.
export const SCAN_AFTER_PAYMENT =
  "The booth is checking your payment. You can scan the code at the counter after that.";

// The method could not be read, so this has to hold for a tap or a scan booth.
const EITHER_WAY =
  "Scan the code at the counter if there is one, or reload this page. You can also ask the staff for help with your order number.";

// Where staff may have no way to check a customer in, nothing is promised.
export const ASK_STAFF = "Ask the staff for help with your order number.";

// The way out when the scan does not work: staff check the customer in.
export const TELL_STAFF =
  "Tell the staff your order number and they can check you in.";

// Overrides for the same statuses while the stall is still checking a payment
// the customer has sent — the kitchen may already be moving, but the text must
// not imply payment is settled when it isn't, nor ask again for a payment
// already made. "completed"/"cancelled" aren't listed: a cancelled order never
// shows the pay panel (see order-status page's showPay gate).
const PAYMENT_CHECK_COPY: Partial<
  Record<OrderStatus, { headline: string; detail: string }>
> = {
  pending: {
    headline: "We've got your order",
    detail: "The booth starts once it has checked your payment.",
  },
  confirmed: {
    headline: "We've got your order",
    detail: "The booth starts once it has checked your payment.",
  },
  preparing: {
    headline: "We're making it now",
    detail: "The booth is still checking your payment. Stay close.",
  },
  ready: {
    headline: "It's ready",
    detail: "Come to the counter. The booth will check your payment there.",
  },
};

// The pill carries the whole offer and the sheet carries the detail.
export const ALERT_COPY = {
  pill: "Alert me when it's ready",
  pillOn: "Alerts on",
  pillSoundOnly: "Sound only",
  pillBusy: "Just a sec…",
  keepOpen: "Or keep this page open, it updates by itself.",
  title: "Alert me when it's ready",
  description: "Choose how the booth should tell you.",
  browserTitle: "This browser",
  browserHint: "Chimes here. Keep this page open.",
  browserHintPopup: "A popup and a chime, even with the tab in the back.",
  browserOn: "On",
  browserSoundOnly: "Sound only",
  browserTurnOn: "Turn on",
  telegramTitle: "Telegram",
  telegramHint: "Via the Merqo bot",
  telegramConnect: "Connect",
  telegramConnectLabel: "Connect on Telegram (opens in a new tab)",
  telegramConnected: "Connected on Telegram",
  telegramConnectedHint: "We'll message you when it's ready.",
  browserBlocked: "Notifications are blocked in this browser's settings.",
  howTitle: "How alerts work",
  howBody:
    "This browser alerts you while this page is open. Telegram can reach you with the screen locked once you connect it. The browser only tells you about this order. The Telegram bot may also message you about other merqo services you use, as its disclosure says.",
  privacy: "Privacy Policy",
} as const;

export const RECEIPT_COPY = {
  open: "Email me a receipt",
  label: "Email",
  close: "Close",
  placeholder: "you@example.com",
  submit: "Send receipt",
  busy: "Sending…",
  consent: "We send it once and don't keep your email.",
  success: "Receipt sent. Check your inbox.",
  another: "Send to another email",
  errors: {
    invalid_email: "Check the email address.",
    not_found: "This order can't take a receipt any more.",
    rate_limited: "Too many tries. Wait a minute and try again.",
    unavailable: "Receipts can't be sent right now.",
  },
} as const;

/** Shown while the phone itself reports no network, before any poll has failed. */
export const OFFLINE_NOTICE =
  "No connection. We'll update this page when you're back online.";

/** What to say once the page has lost touch with the stall's board. */
export function staleNotice(lastCheckedAt: number | null): string {
  if (lastCheckedAt === null) return "No connection. Trying again.";
  const time = formatTime(lastCheckedAt);
  return `No connection. Last checked ${time}.`;
}

type StatusCopy = { headline: string; detail: string };

// What a pending order at an arrival booth says while it waits for the
// customer.
function arrivalCopy(
  awaitingPayment: boolean,
  method: ArrivalConfirmMethod | "unknown",
): StatusCopy {
  if (method === "unknown")
    return {
      headline: awaitingPayment
        ? STATUS_COPY.pending.headline
        : "Check in when you're at the counter",
      detail: awaitingPayment
        ? `The booth is checking your payment. After that: ${EITHER_WAY.charAt(0).toLowerCase()}${EITHER_WAY.slice(1)}`
        : `We make it fresh, so we start once you arrive. ${EITHER_WAY}`,
    };
  const scan = method === "qr_scan";
  if (awaitingPayment)
    return {
      headline: STATUS_COPY.pending.headline,
      detail: scan ? SCAN_AFTER_PAYMENT : ARRIVAL_AFTER_PAYMENT,
    };
  if (scan)
    return {
      headline: "Scan the code at the counter",
      detail: `We make it fresh, so we start once you arrive. If the scan does not work: ${TELL_STAFF.charAt(0).toLowerCase()}${TELL_STAFF.slice(1)}`,
    };
  return {
    headline: "Tap when you're at the counter",
    detail: "We make it fresh, so we start once you arrive.",
  };
}

/** The headline and the one line under it for where an order stands. */
export function statusCopy(
  status: OrderStatus,
  {
    needsArrival,
    awaitingPayment,
    paymentSent,
    cancelReason = null,
    arrivalMethod = "tap",
  }: {
    needsArrival: boolean;
    awaitingPayment: boolean;
    paymentSent: boolean;
    cancelReason?: CancelReason | null;
    arrivalMethod?: ArrivalConfirmMethod | "unknown";
  },
): StatusCopy {
  if (needsArrival) return arrivalCopy(awaitingPayment, arrivalMethod);
  if (status === "cancelled" && paymentSent)
    return {
      headline: STATUS_COPY.cancelled.headline,
      detail: CANCELLED_AFTER_PAYMENT_DETAIL,
    };
  if (
    status === "cancelled" &&
    cancelReason &&
    CANCEL_REASON_COPY[cancelReason]
  )
    return CANCEL_REASON_COPY[cancelReason];
  if (awaitingPayment) return PAYMENT_CHECK_COPY[status] ?? STATUS_COPY[status];
  return STATUS_COPY[status];
}
