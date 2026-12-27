// PostgREST's and Postgres's codes for a function that does not exist.
const MISSING_FUNCTION_CODES = new Set(["PGRST202", "42883"]);

// Once per server instance: these callers run on every poll.
const warned = new Set<string>();

/**
 * Whether an RPC failed only because its migration has not been applied yet,
 * so the caller may use its table reads instead. Any other error is an error.
 * Warns the first time for each function: an argument name that drifts from
 * the SQL one gives the same code and would otherwise fall back unnoticed.
 */
export function isMissingFunction(
  error: { code?: string },
  functionName: string,
): boolean {
  if (!MISSING_FUNCTION_CODES.has(error.code ?? "")) return false;
  if (!warned.has(functionName)) {
    warned.add(functionName);
    console.warn(
      `${functionName} not found (${error.code}), reading the tables instead`,
    );
  }
  return true;
}
