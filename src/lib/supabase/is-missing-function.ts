// PostgREST's and Postgres's codes for a function that does not exist.
const MISSING_FUNCTION_CODES = new Set(["PGRST202", "42883"]);

/**
 * Whether an RPC failed only because its migration has not been applied yet,
 * so the caller may use its table reads instead. Any other error is an error.
 */
export function isMissingFunction(error: { code?: string }): boolean {
  return MISSING_FUNCTION_CODES.has(error.code ?? "");
}
