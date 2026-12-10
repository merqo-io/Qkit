import { z } from "zod";
import { uuidSchema } from "@/lib/schemas";

export const EVENT_KINDS = ["webhook_rejected", "action_error"] as const;
export const EVENT_WINDOWS = ["24h", "7d", "30d"] as const;
export const EVENT_LIMIT = 200;

const WINDOW_MS: Record<(typeof EVENT_WINDOWS)[number], number> = {
  "24h": 86_400_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
};

const feedSchema = z.object({
  kind: z.enum(EVENT_KINDS).optional().catch(undefined),
  vendor: z.uuid().optional().catch(undefined),
  window: z.enum(EVENT_WINDOWS).catch("7d"),
});

export type OpsEventsFilter = z.infer<typeof feedSchema>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Validates /admin/events searchParams; bad values fall back to defaults (7d, no kind/vendor). */
export function parseOpsEventsFilter(
  raw: Record<string, string | string[] | undefined>,
): OpsEventsFilter {
  const parsed = feedSchema.parse({
    kind: first(raw.kind),
    vendor: first(raw.vendor),
    window: first(raw.window),
  });
  return parsed.vendor
    ? { ...parsed, vendor: parsed.vendor.toLowerCase() }
    : parsed;
}

/** ISO lower bound of the chosen window. */
export function windowStart(
  window: OpsEventsFilter["window"],
  nowMs: number,
): string {
  return new Date(nowMs - WINDOW_MS[window]).toISOString();
}

export type OpsEventRow = {
  id: number;
  vendor_id: string;
  kind: string;
  ref: string;
  code: string;
  created_at: string;
};

export type OpsEventView = {
  id: number;
  at: string;
  kind: string;
  vendorId: string;
  vendorName: string;
  code: string;
  ref: string;
  orderHref: string | null;
};

/** Adds the vendor name and an order link (only when `ref` is a uuid). */
export function shapeOpsEvents(
  rows: OpsEventRow[],
  vendorNames: Map<string, string>,
): OpsEventView[] {
  return rows.map((r) => ({
    id: r.id,
    at: r.created_at,
    kind: r.kind,
    vendorId: r.vendor_id,
    vendorName: vendorNames.get(r.vendor_id) ?? "Unknown vendor",
    code: r.code,
    ref: r.ref,
    orderHref: uuidSchema.safeParse(r.ref).success
      ? `/admin/orders/${r.ref}`
      : null,
  }));
}
