import { formatMoney, type AdminOverviewProps } from "@merqo/ui";
import type { ActivationFunnel } from "@/lib/admin/stats";
import { pctChange } from "@/lib/stats";
import { atLeast } from "./attention-items";

/** What a figure reads when the query behind it failed. */
export const UNAVAILABLE = "Unavailable";

const show = (n: number | null) => (n === null ? UNAVAILABLE : String(n));

function change(current: number, prior: number): string {
  const pct = pctChange(current, prior);
  if (pct === null) return "none in the 7 days before";
  const rounded = Math.round(Math.abs(pct));
  if (rounded === 0) return "same as the 7 days before";
  return `${pct > 0 ? "up" : "down"} ${rounded}% on the 7 days before`;
}

const sentence = (words: string) =>
  `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

export type KeyNumbers = {
  gmvCents30d: number | null;
  activeVendors30d: number | null;
  orders: { last7d: number; prior7d: number } | null;
  vendorTotal: number | null;
  paid: { count: number; capped: boolean } | null;
  signups7d: number | null;
  signupsPrior7d: number | null;
  activeBooths: number | null;
};

function vendorDetail(n: KeyNumbers): string {
  const paid = n.paid
    ? `${atLeast(n.paid.count, n.paid.capped)} paid`
    : "Paid count unavailable";
  if (n.signups7d === null) {
    return `All time. ${paid}. 7 day signups unavailable`;
  }
  const trend =
    n.signupsPrior7d === null
      ? ""
      : `, ${change(n.signups7d, n.signupsPrior7d)}`;
  return `All time. ${paid}. ${n.signups7d} signed up in 7 days${trend}`;
}

export function keyNumbers(
  n: KeyNumbers,
): NonNullable<AdminOverviewProps["metrics"]> {
  return [
    {
      label: "GMV, 30 days",
      value: n.gmvCents30d === null ? UNAVAILABLE : formatMoney(n.gmvCents30d),
      detail: "Vendor sales, cancelled orders left out",
    },
    {
      label: "Active vendors, 30 days",
      value: show(n.activeVendors30d),
      detail: "With an order in the last 30 days",
    },
    {
      label: "Orders, 7 days",
      value: show(n.orders?.last7d ?? null),
      detail: n.orders
        ? sentence(change(n.orders.last7d, n.orders.prior7d))
        : "Last 7 days",
    },
    {
      label: "Vendors",
      value: show(n.vendorTotal),
      detail: vendorDetail(n),
      href: "/admin/vendors",
    },
    {
      label: "Active booths",
      value: show(n.activeBooths),
      detail: "Now",
    },
  ];
}

export type FunnelAvailability = {
  signedUp: boolean;
  withBooth: boolean;
  withOrder: boolean;
  paid: boolean;
};

const STAGES = [
  { key: "signedUp", label: "Signed up" },
  { key: "withBooth", label: "Created a booth" },
  { key: "withOrder", label: "Took an order" },
  { key: "paid", label: "Subscribed" },
] as const;

/** Each stage with its share of the one before, when both could be read. */
export function funnelRows(
  funnel: ActivationFunnel,
  known: FunnelAvailability,
  paidCapped: boolean,
) {
  return STAGES.map(({ key, label }, i) => {
    if (!known[key]) return { label, value: UNAVAILABLE };
    const count = atLeast(funnel[key], key === "paid" && paidCapped);
    const before = i === 0 ? null : STAGES[i - 1].key;
    // A share of a count that stopped at its limit would be understated.
    const partial = key === "paid" && paidCapped;
    if (!before || !known[before] || partial) return { label, value: count };
    const step = funnel[before]
      ? Math.round((funnel[key] / funnel[before]) * 100)
      : 0;
    return { label, value: `${count} · ${step}%` };
  });
}
