import { StatusBadge } from "@merqo/ui";
import { formatStamp } from "@/lib/admin/order-inspector";
import type {
  CronHealthSummary,
  JobHealth,
  JobState,
} from "@/lib/admin/schema-cron-health";

const GOOD = "text-status-ready border-status-ready/35 bg-status-ready/12";
const BAD =
  "text-status-cancelled border-status-cancelled/35 bg-status-cancelled/12";
const WARN =
  "text-status-pending border-status-pending/35 bg-status-pending/12";
const MUTED =
  "text-status-completed border-status-completed/35 bg-status-completed/12";

const STATE_CONFIG: Record<JobState, { label: string; className: string }> = {
  ok: { label: "OK", className: GOOD },
  failed: { label: "Last run failed", className: BAD },
  stale: { label: "No recent success", className: BAD },
  off: { label: "Switched off", className: WARN },
  no_run: { label: "No run recorded yet", className: MUTED },
  missing: { label: "Missing", className: BAD },
  not_reporting: { label: "Not set up or not reporting", className: WARN },
  unknown: { label: "Unknown", className: MUTED },
};

function detailLines(job: JobHealth): string[] {
  if (job.state === "missing") return ["Not scheduled in this database."];
  const lines = [`Schedule: ${job.schedule}`];
  if (job.lastRunAt) {
    lines.push(
      `Last run: ${formatStamp(job.lastRunAt)} (${job.lastRunStatus})`,
    );
  }
  if (job.name === "qkit-payment-check") {
    lines.push(
      job.heartbeatAt
        ? `Last completed check: ${formatStamp(job.heartbeatAt)}`
        : "No completed check on record. See docs/DEPLOY.md, Scheduled payment check.",
    );
  } else if (job.lastSuccessAt) {
    lines.push(`Last success: ${formatStamp(job.lastSuccessAt)}`);
  }
  return lines;
}

export function JobHealthList({ health }: { health: CronHealthSummary }) {
  if (health.state !== "ok") {
    return (
      <p className="text-sm text-muted-foreground">
        {health.state === "not_installed"
          ? "Job health is not available yet. Apply migration 0157 in the SQL editor."
          : "Job health is not available: the scheduled job history could not be read."}
      </p>
    );
  }
  return (
    <ul className="space-y-2 text-sm">
      {health.jobs.map((job) => (
        <li key={job.name} className="rounded-md border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-all font-mono">{job.name}</span>
            <StatusBadge status={job.state} config={STATE_CONFIG} />
          </div>
          {detailLines(job).map((line) => (
            <span
              key={line}
              className="block break-words text-muted-foreground"
            >
              {line}
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}
