import { z } from "zod";

export const cronHealthSchema = z.array(
  z.object({
    name: z.string(),
    schedule: z.string(),
    active: z.boolean(),
    last_run_status: z.string().nullable(),
    last_run_at: z.string().nullable(),
    last_success_at: z.string().nullable(),
    heartbeat_at: z.string().nullable(),
  }),
);

export type CronHealthEntry = z.infer<typeof cronHealthSchema>[number];

const PAYMENT_CHECK_JOB = "qkit-payment-check";

/** Every job the migrations schedule. */
export const EXPECTED_CRON_JOBS: readonly string[] = [
  "qkit-sweep-stale-orders",
  PAYMENT_CHECK_JOB,
  "qkit-ops-events-purge",
  "qkit-order-idempotency-purge",
  "qkit-cron-history-purge",
];

// The age at which qkit.sweep_stale_orders (0155) stops trusting the heartbeat.
const HEARTBEAT_MAX_AGE_MS = 15 * 60_000;

export type JobState =
  | "ok"
  | "failed"
  | "stale"
  | "off"
  | "no_run"
  | "missing"
  | "not_reporting"
  | "unknown";

export type JobHealth = {
  name: string;
  state: JobState;
  schedule: string | null;
  lastRunStatus: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  heartbeatAt: string | null;
};

export type CronHealthSummary =
  | { state: "not_installed" }
  | { state: "unreadable" }
  | { state: "ok"; jobs: JobHealth[] };

/**
 * How long a job may go without a success before it counts as stopped: three
 * intervals for an every-N-minutes schedule, 26 hours for a daily one. Null for
 * any other schedule text, so nothing is guessed.
 */
export function maxSuccessAgeMs(schedule: string): number | null {
  const fields = schedule.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const [minute, hour, ...date] = fields;
  if (date.some((f) => f !== "*")) return null;
  if (hour === "*") {
    const every = /^\*(?:\/([1-9]|[1-5]\d))?$/.exec(minute);
    return every ? 3 * Number(every[1] ?? 1) * 60_000 : null;
  }
  const daily = /^[0-5]?\d$/.test(minute) && /^(?:[01]?\d|2[0-3])$/.test(hour);
  return daily ? 26 * 3_600_000 : null;
}

function olderThan(iso: string, maxAgeMs: number, nowMs: number): boolean {
  return nowMs - Date.parse(iso) > maxAgeMs;
}

function jobState(entry: CronHealthEntry, nowMs: number): JobState {
  if (!entry.active) return "off";
  // The payment check's run "succeeds" even when it sends nothing, so only the
  // heartbeat the app writes after a real check counts.
  if (entry.name === PAYMENT_CHECK_JOB) {
    if (!entry.heartbeat_at) return "not_reporting";
    return olderThan(entry.heartbeat_at, HEARTBEAT_MAX_AGE_MS, nowMs)
      ? "stale"
      : "ok";
  }
  if (entry.last_run_status === "failed") return "failed";
  if (!entry.last_run_at && !entry.last_success_at) return "no_run";
  const maxAge = maxSuccessAgeMs(entry.schedule);
  if (maxAge === null) return "unknown";
  return !entry.last_success_at ||
    olderThan(entry.last_success_at, maxAge, nowMs)
    ? "stale"
    : "ok";
}

/** One state per expected job. */
export function summarizeCronHealth(
  health: CronHealthEntry[] | null | undefined,
  nowMs: number,
): CronHealthSummary {
  if (health === undefined) return { state: "not_installed" };
  if (health === null) return { state: "unreadable" };
  const jobs = EXPECTED_CRON_JOBS.map((name): JobHealth => {
    const entry = health.find((e) => e.name === name);
    return {
      name,
      state: entry ? jobState(entry, nowMs) : "missing",
      schedule: entry?.schedule ?? null,
      lastRunStatus: entry?.last_run_status ?? null,
      lastRunAt: entry?.last_run_at ?? null,
      lastSuccessAt: entry?.last_success_at ?? null,
      heartbeatAt: entry?.heartbeat_at ?? null,
    };
  });
  return { state: "ok", jobs };
}
