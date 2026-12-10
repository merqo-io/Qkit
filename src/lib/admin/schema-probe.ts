import {
  buildSchemaReport,
  parseSchemaProbe,
  type SchemaReport,
} from "@/lib/admin/schema-check";

export type SchemaProbeResult =
  | { state: "ok"; report: SchemaReport }
  | { state: "not_installed" }
  | { state: "error"; message: string };

type RpcError = { code?: string; message?: string } | null;

export type ProbeCaller = () => PromiseLike<{
  data: unknown;
  error: RpcError;
}>;

const MISSING_FUNCTION_CODES = new Set(["PGRST202", "42883"]);

/**
 * Runs the probe and folds every outcome into a renderable state. A missing
 * function is an expected state (the owner has not applied the migration yet),
 * not an error.
 */
export async function runSchemaProbe(
  call: ProbeCaller,
): Promise<SchemaProbeResult> {
  const { data, error } = await call();
  if (error) {
    if (
      (error.code && MISSING_FUNCTION_CODES.has(error.code)) ||
      /could not find the function/i.test(error.message ?? "")
    ) {
      return { state: "not_installed" };
    }
    return { state: "error", message: error.message ?? "Probe failed" };
  }
  const parsed = (() => {
    try {
      return parseSchemaProbe(data);
    } catch {
      return null;
    }
  })();
  if (!parsed) {
    return { state: "error", message: "Probe returned an unexpected shape." };
  }
  return { state: "ok", report: buildSchemaReport(parsed) };
}

/** Names the deployment so the owner knows which database was inspected. */
export function environmentLabel(vercelEnv: string | undefined): string {
  if (vercelEnv === "production") return "Production";
  if (vercelEnv === "preview") return "Staging (preview)";
  return "Local";
}
