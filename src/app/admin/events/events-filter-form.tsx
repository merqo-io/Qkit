import {
  EVENT_KINDS,
  EVENT_WINDOWS,
  type OpsEventsFilter,
} from "@/lib/admin/ops-events-feed";

const FIELD = "min-h-11 rounded-lg border bg-background px-3 text-sm";

/** Plain GET form so filters live in the URL and need no client JS. */
export function EventsFilterForm({ filter }: { filter: OpsEventsFilter }) {
  return (
    <form
      method="get"
      action="/admin/events"
      className="flex flex-wrap items-end gap-3"
    >
      <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
        Kind
        <select name="kind" defaultValue={filter.kind ?? ""} className={FIELD}>
          <option value="">All</option>
          {EVENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
        Vendor id
        <input
          name="vendor"
          defaultValue={filter.vendor ?? ""}
          placeholder="vendor uuid"
          className={FIELD}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
        Window
        <select name="window" defaultValue={filter.window} className={FIELD}>
          {EVENT_WINDOWS.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>
      </label>
      <button
        type="submit"
        className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground"
      >
        Filter
      </button>
    </form>
  );
}
