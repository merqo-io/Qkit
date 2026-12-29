import type { SchemaProbeResult } from "@/lib/admin/schema-probe";
import { JobHealthList } from "./job-health";

const HEADING =
  "text-xs font-semibold uppercase tracking-wider text-muted-foreground";

export function SchemaReportView({ result }: { result: SchemaProbeResult }) {
  if (result.state === "not_installed") {
    return (
      <p className="rounded-md border p-4 text-sm">
        Schema probe not installed. Apply migration 0145 in the SQL editor.
      </p>
    );
  }
  if (result.state === "error") {
    return (
      <p className="rounded-md border border-destructive p-4 text-sm">
        The schema probe failed. Check the server logs.
      </p>
    );
  }

  const { migrations, grants, cronHealth } = result.report;
  const missing = migrations.filter((m) => m.status === "missing");
  const unverifiable = migrations.filter((m) => m.status === "unverifiable");

  return (
    <>
      <p className="text-sm">
        {missing.length} migrations look unapplied, {grants.length} grant
        warnings.
      </p>
      <p className="text-sm text-muted-foreground">
        {unverifiable.length} migrations cannot be verified, so nothing missing
        does not mean everything is applied.
      </p>

      <section className="space-y-3">
        <h2 className={HEADING}>Scheduled jobs</h2>
        <JobHealthList health={cronHealth} />
      </section>

      <section className="space-y-3">
        <h2 className={HEADING}>Missing migrations</h2>
        {missing.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Every verifiable migration is present.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {missing.map((m) => (
              <li
                key={m.migration}
                className="rounded-md border p-3 wrap-anywhere"
              >
                <span className="font-mono">{m.file}</span>
                <span className="block text-muted-foreground">
                  Not found: {m.reasons.join(", ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className={HEADING}>Function grants</h2>
        {grants.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Anon and authenticated can execute exactly the expected functions.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {grants.map((g) => (
              <li
                key={`${g.kind}-${g.role}-${g.name}-${g.args}`}
                className="rounded-md border p-3 wrap-anywhere"
              >
                <span className="font-mono">
                  {g.name}({g.args})
                </span>
                <span className="block text-muted-foreground">
                  {g.kind === "unexpected_execute"
                    ? `${g.role} can execute it but should not`
                    : `${g.role} cannot execute it but should`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className={HEADING}>Not verifiable</h2>
        <ul className="space-y-1 text-sm text-muted-foreground">
          {unverifiable.map((m) => (
            <li key={m.migration} className="wrap-anywhere">
              <span className="font-mono">{m.file}</span>
              {m.reasons.length > 0 ? `: ${m.reasons.join(" ")}` : ""}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
