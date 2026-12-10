import type { OrderSearchParams } from "@/lib/admin/order-inspector";

const FIELD =
  "min-h-11 rounded-lg border bg-background px-3 text-sm placeholder:text-muted-foreground";

/** Plain GET form so filters live in the URL and need no client JS. */
export function OrderSearchForm({ params }: { params: OrderSearchParams }) {
  return (
    <form
      method="get"
      action="/admin/orders"
      className="flex flex-wrap items-end gap-3"
    >
      <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
        Order number or id
        <input
          name="q"
          defaultValue={params.q}
          placeholder="0042 or order uuid"
          className={FIELD}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
        Booth name or id
        <input
          name="booth"
          defaultValue={params.booth}
          placeholder="Kopitiam"
          className={FIELD}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
        From
        <input
          type="date"
          name="from"
          defaultValue={params.from ?? ""}
          className={FIELD}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
        To
        <input
          type="date"
          name="to"
          defaultValue={params.to ?? ""}
          className={FIELD}
        />
      </label>
      <button
        type="submit"
        className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground"
      >
        Search
      </button>
    </form>
  );
}
