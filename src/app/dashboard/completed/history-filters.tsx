import Link from "next/link";
import { PAYMENT_LABELS } from "@/lib/vendor-orders/display";
import {
  HISTORY_PAYMENT_STATUSES,
  HISTORY_STATUSES,
  SEARCH_MAX_LENGTH,
  type HistoryFilters,
} from "@/lib/vendor-orders/filters";

const FIELD =
  "min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm";
const LABEL = "flex flex-col gap-1 text-xs font-medium text-muted-foreground";

const RANGE_OPTIONS = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "all", label: "All time" },
];

const STATUS_LABELS: Record<string, string> = {
  pending: "Waiting",
  confirmed: "Confirmed",
  preparing: "Preparing",
  ready: "Ready",
  completed: "Completed",
  cancelled: "Cancelled",
};

const SOURCE_OPTIONS = [
  { value: "qr", label: "QR order" },
  { value: "walkup", label: "Walk-up" },
];

export function HistoryFilterForm({
  filters,
  booths,
  dailyNumbers = false,
}: {
  filters: HistoryFilters;
  booths: { id: string; name: string }[];
  dailyNumbers?: boolean;
}) {
  const customDates = Boolean(filters.fromDate || filters.toDate);
  return (
    <form
      method="get"
      action="/dashboard/insights"
      aria-label="Filter order history"
      className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      <input type="hidden" name="view" value="orders" />
      <label className={LABEL}>
        Search
        <input
          type="search"
          name="q"
          defaultValue={filters.q ?? ""}
          maxLength={SEARCH_MAX_LENGTH}
          placeholder={
            dailyNumbers ? "Customer name" : "Order # or customer name"
          }
          className={FIELD}
        />
      </label>
      {booths.length > 1 && (
        <label className={LABEL}>
          Booth
          <select
            name="booth"
            defaultValue={filters.boothId ?? ""}
            className={FIELD}
          >
            <option value="">All booths</option>
            {booths.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={LABEL}>
        Date range
        <select
          name="range"
          defaultValue={customDates ? "today" : filters.range}
          className={FIELD}
        >
          {RANGE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        From (overrides range)
        <input
          type="date"
          name="from"
          defaultValue={filters.fromDate ?? ""}
          className={FIELD}
        />
      </label>
      <label className={LABEL}>
        To
        <input
          type="date"
          name="to"
          defaultValue={filters.toDate ?? ""}
          className={FIELD}
        />
      </label>
      <label className={LABEL}>
        Status
        <select
          name="status"
          defaultValue={filters.status ?? ""}
          className={FIELD}
        >
          <option value="">All statuses</option>
          <option value="active">Not cancelled</option>
          {HISTORY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        Payment
        <select
          name="payment"
          defaultValue={filters.payment ?? ""}
          className={FIELD}
        >
          <option value="">Any payment</option>
          <option value="paid">Paid</option>
          {HISTORY_PAYMENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {PAYMENT_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        Source
        <select
          name="source"
          defaultValue={filters.source ?? ""}
          className={FIELD}
        >
          <option value="">Any source</option>
          {SOURCE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
        <button
          type="submit"
          className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground"
        >
          Apply filters
        </button>
        <Link
          href="/dashboard/insights?view=orders"
          className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
        >
          Reset
        </Link>
      </div>
    </form>
  );
}
