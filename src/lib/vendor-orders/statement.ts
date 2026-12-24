import { businessDayKey } from "@/lib/insights/day-summary";
import { parseOrderItems } from "@/lib/schemas";
import {
  isPayCode,
  matchesReference,
  parseReferenceQuery,
} from "@/lib/payment-reference";
import type { OrderStatus, PaymentKind, PaymentStatus } from "@/lib/types";
import { PAID_PAYMENT_STATUSES } from "@/lib/vendor-orders/filters";

export type StatementRow = {
  id: string;
  booth_id: string;
  order_number: string | null;
  customer_name: string;
  items: unknown;
  status: OrderStatus;
  total_cents: number;
  payment_status: PaymentStatus;
  payment_method_kind: PaymentKind | null;
  created_at: string;
  pay_code?: string | null;
  discount_cents: number;
};

export type StatementDay = {
  /** Business day (YYYY-MM-DD, a day runs to 04:00 SGT). */
  day: string;
  rows: StatementRow[];
  receivedCents: number;
  pendingCents: number;
};

const PENDING_PAYMENT_STATUSES: PaymentStatus[] = ["pending", "claimed"];

export function isCancelled(row: StatementRow): boolean {
  return row.status === "cancelled";
}

/** An order whose money is still owed or unchecked; cancelled orders owe nothing. */
export function isPendingPayment(row: StatementRow): boolean {
  return (
    !isCancelled(row) && PENDING_PAYMENT_STATUSES.includes(row.payment_status)
  );
}

function isReceived(row: StatementRow): boolean {
  return (
    !isCancelled(row) && PAID_PAYMENT_STATUSES.includes(row.payment_status)
  );
}

/**
 * Groups newest-first rows by business day. Inside a day the unpaid and
 * to-check orders come first because they are the ones the vendor must act
 * on; each half keeps its newest-first order.
 */
export function groupByBusinessDay(rows: StatementRow[]): StatementDay[] {
  const days = new Map<string, StatementRow[]>();
  for (const row of rows) {
    const key = businessDayKey(row.created_at);
    const bucket = days.get(key);
    if (bucket) bucket.push(row);
    else days.set(key, [row]);
  }
  return [...days.entries()].map(([day, dayRows]) => ({
    day,
    rows: [
      ...dayRows.filter(isPendingPayment),
      ...dayRows.filter((r) => !isPendingPayment(r)),
    ],
    receivedCents: sum(dayRows.filter(isReceived)),
    pendingCents: sum(dayRows.filter(isPendingPayment)),
  }));
}

function sum(rows: StatementRow[]): number {
  return rows.reduce((total, r) => total + r.total_cents, 0);
}

function amountText(cents: number): string {
  return (cents / 100).toFixed(2);
}

/**
 * Search over what a vendor reads in the list: the number they see, the
 * customer name, any item name, the amount ("4.50", "$4.50", "S$4"), or the
 * bank reference on a PayNow payment ("007-18DEC").
 */
export function matchesStatementSearch(
  row: StatementRow,
  query: string,
  shownNumber: string | null,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystacks = [
    shownNumber ?? "",
    row.order_number ?? "",
    row.customer_name,
    ...parseOrderItems(row.items).map((i) => i.name),
  ];
  if (haystacks.some((h) => h.toLowerCase().includes(q))) return true;
  const ref = parseReferenceQuery(q);
  if (
    ref &&
    matchesReference(ref, shownNumber, row.created_at, row.pay_code ?? null)
  )
    return true;
  if (
    row.pay_code &&
    isPayCode(row.pay_code) &&
    q === row.pay_code.toLowerCase()
  )
    return true;
  const money = q.replace(/^s?\$/, "").replaceAll(",", "");
  return (
    /^\d+(\.\d{0,2})?$/.test(money) &&
    amountText(row.total_cents).includes(money)
  );
}

const CSV_HEADER = [
  "Order",
  "Date",
  "Time (SGT)",
  "Customer",
  "Items",
  "Method",
  "Status",
  "Payment",
  "Amount (SGD)",
  "Booth",
  "Discount (SGD)",
] as const;

const METHOD_LABELS: Record<PaymentKind, string> = {
  paynow: "QR",
  pointer: "Pay at counter",
};

export function methodLabel(kind: PaymentKind | null): string {
  return kind ? METHOD_LABELS[kind] : "Not paid online";
}

const SGT_DATE_TIME = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Singapore",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function sgtParts(iso: string): { date: string; time: string } {
  const p = Object.fromEntries(
    SGT_DATE_TIME.formatToParts(new Date(iso)).map((x) => [x.type, x.value]),
  );
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
  };
}

// A cell starting with = + - @ runs as a formula when the CSV opens in a
// spreadsheet, and customer names are free text.
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function statementCsv(
  rows: StatementRow[],
  paymentLabels: Record<PaymentStatus, string>,
  numberOf: (row: StatementRow) => string | null,
  boothNameOf: (row: StatementRow) => string,
): string {
  const lines = rows.map((row) => {
    const { date, time } = sgtParts(row.created_at);
    const items = parseOrderItems(row.items)
      .map((i) => `${i.quantity} x ${i.name}`)
      .join("; ");
    return [
      numberOf(row) ?? "",
      date,
      time,
      row.customer_name,
      items,
      methodLabel(row.payment_method_kind),
      row.status,
      paymentLabels[row.payment_status],
      amountText(row.total_cents),
      boothNameOf(row),
      amountText(row.discount_cents),
    ]
      .map(csvCell)
      .join(",");
  });
  return [CSV_HEADER.join(","), ...lines].join("\n");
}

/**
 * One page of the grouped list. A day split across pages keeps the totals of
 * the whole day, so a header never shows a partial sum.
 */
export function paginateDays(
  days: StatementDay[],
  page: number,
  pageSize: number,
): { days: StatementDay[]; total: number } {
  const flat = days.flatMap((d) => d.rows.map((row) => ({ day: d, row })));
  const slice = flat.slice((page - 1) * pageSize, page * pageSize);
  const out: StatementDay[] = [];
  for (const { day, row } of slice) {
    const last = out.at(-1);
    if (last?.day === day.day) last.rows.push(row);
    else out.push({ ...day, rows: [row] });
  }
  return { days: out, total: flat.length };
}

/**
 * When the read stopped at its row limit, the oldest business day is cut
 * mid-way and its totals would be understated, so that day is left out. A
 * read that is a single day is kept whole rather than emptied.
 */
export function dropPartialOldestDay(rows: StatementRow[]): StatementRow[] {
  const last = rows.at(-1);
  if (!last) return rows;
  const oldest = businessDayKey(last.created_at);
  const kept = rows.filter((r) => businessDayKey(r.created_at) !== oldest);
  return kept.length === 0 ? rows : kept;
}
