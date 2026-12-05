/* eslint-disable no-restricted-syntax -- email clients do not resolve CSS variables, so colours stay literal inline styles */
const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Booth, customer and item names are user-controlled, so they never reach the HTML raw. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

export type ReceiptPayment =
  | "not_required"
  | "pending"
  | "claimed"
  | "confirmed";

export type ReceiptLine = {
  name: string;
  quantity: number;
  options: string;
  /** Line total in cents (0 reads as Free), or null when the line is shown without an amount. */
  amountCents: number | null;
};

export type ReceiptInput = {
  boothName: string;
  orderNumber: string | null;
  placedAt: string;
  customerName: string | null;
  lines: ReceiptLine[];
  /** Whether amounts, discount and total are shown. */
  priced: boolean;
  discountLabel: string | null;
  discountCents: number;
  totalCents: number;
  paymentStatus: ReceiptPayment;
  paymentMethodKind: "pointer" | "paynow" | null;
  paidAt: string | null;
  link: string | null;
};

const TIME_ZONE = "Asia/Singapore";

function formatSgt(iso: string, parts: Intl.DateTimeFormatOptions): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-SG", {
    timeZone: TIME_ZONE,
    ...parts,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/** Receipts are for a Singapore stall, so times read in Singapore time wherever the server runs. */
export function formatDateTimeSgt(iso: string): string {
  return formatSgt(iso, { day: "numeric", month: "short", year: "numeric" });
}

function formatTimeSgt(iso: string): string {
  return formatSgt(iso, {});
}

/** Plain SGD formatter: the shared UI package is client-only, and this runs in a server action. */
export function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function paymentLine(
  status: ReceiptPayment,
  kind: "pointer" | "paynow" | null,
  paidAt: string | null,
): string {
  if (status === "confirmed") {
    const method = kind === "paynow" ? "Paid by PayNow" : "Paid";
    const time = paidAt ? formatTimeSgt(paidAt) : "";
    return time ? `${method} at ${time}` : method;
  }
  if (status === "claimed") {
    return "Payment sent, waiting for the stall to confirm";
  }
  if (status === "pending") return "Not paid yet";
  return "Pay at the stall";
}

const FOOTER =
  "This is an order receipt, not a tax invoice. Sent once at your request; we don't keep your email.";

function lineAmount(line: ReceiptLine, priced: boolean): string | null {
  if (!priced || line.amountCents === null) return null;
  return line.amountCents === 0 ? "Free" : formatCents(line.amountCents);
}

function lineLabel(line: ReceiptLine): string {
  return `${line.quantity} x ${line.name}`;
}

function metaLine(input: ReceiptInput, when: string): string {
  return [
    ...(input.orderNumber ? [`Order #${input.orderNumber}`] : []),
    ...(when ? [when] : []),
  ].join(" - ");
}

function textBody(input: ReceiptInput, payment: string, when: string): string {
  const out: string[] = ["Order receipt", input.boothName];
  const meta = metaLine(input, when);
  if (meta) out.push(meta);
  if (input.customerName) out.push(input.customerName);
  const lines = input.lines.map((line) => {
    const shown = lineAmount(line, input.priced);
    const amount = shown ? ` ${shown}` : "";
    const opts = line.options ? `\n   ${line.options}` : "";
    return `${lineLabel(line)}${amount}${opts}`;
  });
  out.push(lines.join("\n"));
  if (input.priced) {
    const money: string[] = [];
    if (input.discountCents > 0) {
      money.push(
        `${input.discountLabel ?? "Discount"} -${formatCents(input.discountCents)}`,
      );
    }
    money.push(`Total ${formatCents(input.totalCents)}`);
    out.push(money.join("\n"));
  }
  out.push(payment);
  if (input.link) out.push(`View your order: ${input.link}`);
  out.push(FOOTER);
  return out.join("\n\n");
}

const WRAP =
  "margin:0;padding:24px 16px;background:#f4f1ec;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1f1b16;";
const CARD =
  "max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:24px;";
const MUTED = "color:#6b645b;";

function htmlRow(left: string, right: string | null, extra = ""): string {
  const amount = right
    ? `<td style="text-align:right;white-space:nowrap;padding:4px 0 4px 12px;vertical-align:top;${extra}">${escapeHtml(right)}</td>`
    : "";
  return `<tr><td style="padding:4px 0;vertical-align:top;${extra}">${left}</td>${amount}</tr>`;
}

function htmlLine(line: ReceiptLine, priced: boolean): string {
  const opts = line.options
    ? `<div style="font-size:14px;${MUTED}">${escapeHtml(line.options)}</div>`
    : "";
  return htmlRow(
    `${escapeHtml(lineLabel(line))}${opts}`,
    lineAmount(line, priced),
  );
}

function htmlMoney(input: ReceiptInput): string {
  if (!input.priced) return "";
  const rows: string[] = [];
  if (input.discountCents > 0) {
    rows.push(
      htmlRow(
        escapeHtml(input.discountLabel ?? "Discount"),
        `-${formatCents(input.discountCents)}`,
        MUTED,
      ),
    );
  }
  rows.push(
    htmlRow(
      "Total",
      formatCents(input.totalCents),
      "font-weight:700;font-size:18px;",
    ),
  );
  return rows.join("");
}

function htmlBody(input: ReceiptInput, payment: string, when: string): string {
  const meta = metaLine(input, when);
  const rows = input.lines.map((l) => htmlLine(l, input.priced)).join("");
  const parts = [
    `<p style="margin:0 0 4px;font-size:14px;letter-spacing:0.06em;text-transform:uppercase;${MUTED}">Order receipt</p>`,
    `<h1 style="margin:0 0 4px;font-size:22px;">${escapeHtml(input.boothName)}</h1>`,
    ...(meta
      ? [`<p style="margin:0;font-size:16px;${MUTED}">${escapeHtml(meta)}</p>`]
      : []),
    ...(input.customerName
      ? [
          `<p style="margin:0;font-size:16px;">${escapeHtml(input.customerName)}</p>`,
        ]
      : []),
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:16px 0;font-size:16px;border-top:1px solid #e6e1d9;">${rows}${htmlMoney(input)}</table>`,
    `<p style="margin:0 0 16px;font-size:16px;">${escapeHtml(payment)}</p>`,
    ...(input.link
      ? [
          `<p style="margin:0 0 16px;font-size:16px;"><a href="${escapeHtml(input.link)}" style="color:#9a5b00;">View your order</a></p>`,
        ]
      : []),
    `<p style="margin:0;font-size:14px;${MUTED}">${escapeHtml(FOOTER)}</p>`,
  ];
  return `<div style="${WRAP}"><div style="${CARD}">${parts.join("")}</div></div>`;
}

export function buildOrderReceiptEmail(input: ReceiptInput): {
  subject: string;
  text: string;
  html: string;
} {
  const payment = paymentLine(
    input.paymentStatus,
    input.paymentMethodKind,
    input.paidAt,
  );
  const when = formatDateTimeSgt(input.placedAt);
  const suffix = input.orderNumber ? ` (order #${input.orderNumber})` : "";
  return {
    subject: `Your receipt from ${input.boothName.replace(/[\s\p{Cc}]+/gu, " ").trim()}${suffix}`,
    text: textBody(input, payment, when),
    html: htmlBody(input, payment, when),
  };
}
