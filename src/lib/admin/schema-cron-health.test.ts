import { describe, expect, it } from "vitest";
import {
  EXPECTED_CRON_JOBS,
  maxSuccessAgeMs,
  summarizeCronHealth,
  type CronHealthEntry,
  type JobState,
} from "@/lib/admin/schema-cron-health";
import { MIGRATION_EXPECTATIONS } from "@/lib/admin/schema-expectations";

const NOW = Date.parse("2026-03-10T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function entry(overrides: Partial<CronHealthEntry> = {}): CronHealthEntry {
  return {
    name: "qkit-sweep-stale-orders",
    schedule: "*/5 * * * *",
    active: true,
    last_run_status: "succeeded",
    last_run_at: ago(2),
    last_success_at: ago(2),
    heartbeat_at: null,
    ...overrides,
  };
}

function stateOf(e: CronHealthEntry): JobState | undefined {
  const summary = summarizeCronHealth([e], NOW);
  if (summary.state !== "ok") return undefined;
  return summary.jobs.find((j) => j.name === e.name)?.state;
}

describe("maxSuccessAgeMs", () => {
  it.each([
    ["qkit-sweep-stale-orders", "*/5 * * * *", 15 * 60_000],
    ["qkit-payment-check", "*/5 * * * *", 15 * 60_000],
    ["qkit-ops-events-purge", "17 3 * * *", 26 * 3_600_000],
    ["qkit-order-idempotency-purge", "27 3 * * *", 26 * 3_600_000],
    ["qkit-cron-history-purge", "37 3 * * *", 26 * 3_600_000],
  ])("reads the schedule of %s", (_name, schedule, expected) => {
    expect(maxSuccessAgeMs(schedule)).toBe(expected);
  });

  it("allows three minutes for an every-minute job", () => {
    expect(maxSuccessAgeMs("* * * * *")).toBe(3 * 60_000);
  });

  it.each([
    "30 seconds",
    "0 * * * *",
    "0 3 * * 1",
    "0 3 1 * *",
    "0,30 * * * *",
    "@daily",
    "99 3 * * *",
  ])("does not guess %s", (schedule) => {
    expect(maxSuccessAgeMs(schedule)).toBeNull();
  });
});

describe("summarizeCronHealth", () => {
  it("separates a probe without the field from an unreadable history", () => {
    expect(summarizeCronHealth(undefined, NOW)).toEqual({
      state: "not_installed",
    });
    expect(summarizeCronHealth(null, NOW)).toEqual({ state: "unreadable" });
  });

  it("reports every expected job as missing when none is scheduled", () => {
    const summary = summarizeCronHealth([], NOW);
    expect(summary.state === "ok" && summary.jobs.map((j) => j.state)).toEqual(
      EXPECTED_CRON_JOBS.map(() => "missing"),
    );
  });

  it.each<[string, Partial<CronHealthEntry>, JobState]>([
    ["a recent success", {}, "ok"],
    ["a failed last run", { last_run_status: "failed" }, "failed"],
    ["an old success", { last_success_at: ago(16) }, "stale"],
    ["runs but no success", { last_success_at: null }, "stale"],
    ["an inactive job", { active: false }, "off"],
    [
      "no run",
      { last_run_status: null, last_run_at: null, last_success_at: null },
      "no_run",
    ],
    ["an unreadable schedule", { schedule: "30 seconds" }, "unknown"],
    [
      "a failed run on an unreadable schedule",
      { schedule: "30 seconds", last_run_status: "failed" },
      "failed",
    ],
  ])("reads %s", (_case, overrides, expected) => {
    expect(stateOf(entry(overrides))).toBe(expected);
  });

  it("gives a daily job 26 hours", () => {
    const daily = { name: "qkit-ops-events-purge", schedule: "17 3 * * *" };
    expect(stateOf(entry({ ...daily, last_success_at: ago(25 * 60) }))).toBe(
      "ok",
    );
    expect(stateOf(entry({ ...daily, last_success_at: ago(27 * 60) }))).toBe(
      "stale",
    );
  });

  it.each<[string, string | null, JobState]>([
    ["a fresh heartbeat", ago(14), "ok"],
    ["an old heartbeat", ago(16), "stale"],
    ["no heartbeat", null, "not_reporting"],
  ])("judges the payment check by %s", (_case, heartbeat_at, expected) => {
    // The run status says the opposite, to show it is not consulted.
    const status = expected === "ok" ? "failed" : "succeeded";
    expect(
      stateOf(
        entry({
          name: "qkit-payment-check",
          last_run_status: status,
          heartbeat_at,
        }),
      ),
    ).toBe(expected);
  });

  it("expects the same jobs as the migration markers", () => {
    const marked = Object.values(MIGRATION_EXPECTATIONS)
      .flatMap((e) => e.markers)
      .flatMap((m) => (m.kind === "cronJob" ? [m.name] : []));
    expect([...EXPECTED_CRON_JOBS].sort()).toEqual(marked.sort());
  });
});
