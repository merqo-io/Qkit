import { z } from "zod";
import {
  cronHealthSchema,
  summarizeCronHealth,
  type CronHealthSummary,
} from "@/lib/admin/schema-cron-health";
import {
  AUTHENTICATED_ONLY_RPCS,
  MIGRATION_EXPECTATIONS,
  PUBLIC_RPCS,
  type MigrationExpectation,
  type SchemaMarker,
} from "@/lib/admin/schema-expectations";

export const schemaProbeSchema = z.object({
  tables: z.record(z.string(), z.array(z.string())),
  functions: z.array(
    z.object({
      name: z.string(),
      is_trigger: z.boolean(),
      args: z.string(),
      anon_execute: z.boolean(),
      authenticated_execute: z.boolean(),
    }),
  ),
  enums: z.record(z.string(), z.array(z.string())),
  indexes: z.array(z.string()),
  constraints: z.array(z.string()),
  triggers: z.array(z.string()),
  cron_jobs: z.array(z.string()).nullable(),
  // Absent until migration 0157 is applied.
  cron_health: cronHealthSchema.nullable().optional(),
});

export type SchemaProbe = z.infer<typeof schemaProbeSchema>;

export type MarkerStatus = "present" | "missing" | "unverifiable";

export type MigrationCheck = {
  migration: string;
  file: string;
  status: MarkerStatus;
  reasons: string[];
};

export type GrantFinding = {
  kind: "unexpected_execute" | "missing_execute";
  role: "anon" | "authenticated";
  name: string;
  args: string;
};

export type SchemaReport = {
  migrations: MigrationCheck[];
  grants: GrantFinding[];
  cronHealth: CronHealthSummary;
};

export function parseSchemaProbe(raw: unknown): SchemaProbe {
  return schemaProbeSchema.parse(raw);
}

function describeMarker(marker: SchemaMarker): string {
  switch (marker.kind) {
    case "table":
    case "noTable":
      return marker.table;
    case "column":
    case "noColumn":
      return `${marker.table}.${marker.column}`;
    case "function":
    case "noFunction":
      return `${marker.name}()`;
    case "enumValue":
      return `${marker.type}.${marker.value}`;
    case "index":
    case "constraint":
    case "trigger":
    case "cronJob":
      return marker.name;
    case "unverifiable":
      return marker.reason;
  }
}

function functionExists(
  probe: SchemaProbe,
  name: string,
  argsInclude: string | undefined,
): boolean {
  return probe.functions.some(
    (fn) =>
      fn.name === name &&
      (argsInclude === undefined || fn.args.includes(argsInclude)),
  );
}

function markerHolds(probe: SchemaProbe, marker: SchemaMarker): boolean | null {
  switch (marker.kind) {
    case "table":
      return marker.table in probe.tables;
    case "column":
      return probe.tables[marker.table]?.includes(marker.column) ?? false;
    case "function":
      return functionExists(probe, marker.name, marker.argsInclude);
    case "enumValue":
      return probe.enums[marker.type]?.includes(marker.value) ?? false;
    case "index":
      return probe.indexes.includes(marker.name);
    case "constraint":
      return probe.constraints.includes(marker.name);
    case "trigger":
      return probe.triggers.includes(marker.name);
    case "cronJob":
      return probe.cron_jobs === null
        ? null
        : probe.cron_jobs.includes(marker.name);
    default:
      return null;
  }
}

const ABSENCE_OF = {
  noTable: "table",
  noColumn: "column",
  noFunction: "function",
} as const;

function checkMarker(probe: SchemaProbe, marker: SchemaMarker): MarkerStatus {
  let holds: boolean | null;
  if (marker.kind in ABSENCE_OF) {
    const kind = ABSENCE_OF[marker.kind as keyof typeof ABSENCE_OF];
    const present = markerHolds(probe, { ...marker, kind } as SchemaMarker);
    holds = present === null ? null : !present;
  } else {
    holds = markerHolds(probe, marker);
  }
  if (holds === null) return "unverifiable";
  return holds ? "present" : "missing";
}

function checkMigration(
  probe: SchemaProbe,
  migration: string,
  expectation: MigrationExpectation,
): MigrationCheck {
  const results = expectation.markers.map((marker) => ({
    marker,
    status: checkMarker(probe, marker),
  }));
  const missing = results.filter((r) => r.status === "missing");
  let status: MarkerStatus = "unverifiable";
  if (missing.length > 0) status = "missing";
  else if (results.some((r) => r.status === "present")) status = "present";
  const reasons =
    missing.length > 0
      ? missing.map((r) => `${r.marker.kind}: ${describeMarker(r.marker)}`)
      : results
          .filter((r) => r.marker.kind === "unverifiable")
          .map((r) => describeMarker(r.marker));
  return { migration, file: expectation.file, status, reasons };
}

export function checkMigrations(probe: SchemaProbe): MigrationCheck[] {
  return Object.entries(MIGRATION_EXPECTATIONS)
    .map(([migration, expectation]) =>
      checkMigration(probe, migration, expectation),
    )
    .sort((a, b) => b.migration.localeCompare(a.migration));
}

export function checkGrants(probe: SchemaProbe): GrantFinding[] {
  const findings: GrantFinding[] = [];
  const everyone = new Set(PUBLIC_RPCS);
  const authenticatedOnly = new Set(AUTHENTICATED_ONLY_RPCS);

  for (const fn of probe.functions) {
    if (fn.is_trigger) continue;
    const base = { name: fn.name, args: fn.args };
    if (fn.anon_execute && !everyone.has(fn.name)) {
      findings.push({ kind: "unexpected_execute", role: "anon", ...base });
    }
    if (
      fn.authenticated_execute &&
      !everyone.has(fn.name) &&
      !authenticatedOnly.has(fn.name)
    ) {
      findings.push({
        kind: "unexpected_execute",
        role: "authenticated",
        ...base,
      });
    }
  }

  const expected: [string, "anon" | "authenticated"][] = [
    ...PUBLIC_RPCS.flatMap((name): [string, "anon" | "authenticated"][] => [
      [name, "anon"],
      [name, "authenticated"],
    ]),
    ...AUTHENTICATED_ONLY_RPCS.map((name): [string, "authenticated"] => [
      name,
      "authenticated",
    ]),
  ];
  for (const [name, role] of expected) {
    const overloads = probe.functions.filter((fn) => fn.name === name);
    if (overloads.length === 0) continue;
    const canExecute = overloads.some((fn) =>
      role === "anon" ? fn.anon_execute : fn.authenticated_execute,
    );
    if (!canExecute) {
      findings.push({
        kind: "missing_execute",
        role,
        name,
        args: overloads.map((fn) => fn.args).join(" | "),
      });
    }
  }
  return findings;
}

export function buildSchemaReport(
  probe: SchemaProbe,
  nowMs: number = Date.now(),
): SchemaReport {
  return {
    migrations: checkMigrations(probe),
    grants: checkGrants(probe),
    cronHealth: summarizeCronHealth(probe.cron_health, nowMs),
  };
}
