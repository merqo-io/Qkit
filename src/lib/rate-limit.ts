import {
  clientIp as sharedClientIp,
  rateLimit as sharedRateLimit,
  rateLimitStrict as sharedRateLimitStrict,
  type RateLimitStore,
} from "@merqo/ui/kit-api";
import { createServiceClient } from "@/lib/supabase/server";

// On Vercel the platform sets and overwrites x-vercel-forwarded-for and
// x-real-ip, so those come first. The left side of x-forwarded-for is
// client-supplied, so the shared helper reads its last hop, the one the proxy
// added. Still a coarse fairness key for the flood guard, not an authz signal.
const TRUSTED_IP_HEADERS = [
  "x-vercel-forwarded-for",
  "x-real-ip",
  "x-forwarded-for",
];

// The "unknown" fallback is acceptable: on Vercel the platform overwrites the
// forwarded headers, so they are never malformed there. Off Vercel, malformed
// headers share one bucket, the same exposure as when the headers are missing.
export function clientIp(hdrs: Headers): string {
  return (
    sharedClientIp(hdrs, { trustedHeaders: TRUSTED_IP_HEADERS }) ?? "unknown"
  );
}

// The service-only DB limiter. A thrown error is how the shared helpers learn
// the store is degraded; the message stays generic because buckets can contain
// order tokens and RPC diagnostics must never echo them.
const store: RateLimitStore = {
  async hit(key, limit, windowSeconds) {
    const supabase = await createServiceClient();
    const { data: allowed, error } = await supabase.rpc("check_rate_limit", {
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) throw new Error("check_rate_limit failed");
    return allowed !== false;
  },
};

/**
 * Server-side fixed-window check. Returns true when the call is allowed. Fails
 * OPEN: any limiter error (infra hiccup) yields `true` so a real customer is
 * never blocked by a degraded limiter. The limiter is defence against floods,
 * not a correctness gate.
 */
export function rateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  return sharedRateLimit(store, key, limit, windowSeconds);
}

// PostgREST's "no such function".
const FUNCTION_NOT_FOUND = "PGRST202";

/** Whether a bucket has room, is full, or the limiter itself failed. */
export type RateLimitState = "open" | "full" | "error";

/**
 * Reads a bucket without counting a hit. A missing function (migration 0154
 * not applied yet) reads as open.
 */
export async function rateLimitState(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitState> {
  try {
    const supabase = await createServiceClient();
    const { data, error } = await supabase.rpc("rate_limit_reached", {
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) return error.code === FUNCTION_NOT_FOUND ? "open" : "error";
    return data === true ? "full" : "open";
  } catch {
    return "error";
  }
}

/**
 * Whether a bucket is already full, without counting a hit. Fails CLOSED like
 * rateLimitStrict.
 */
export async function rateLimitReached(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  return (await rateLimitState(key, limit, windowSeconds)) !== "open";
}

/**
 * Same check, but fails CLOSED: a limiter error denies the call. For anonymous
 * paths that create orders or reach paykit, where an attacker who can degrade
 * the store must not get an unlimited window.
 */
export function rateLimitStrict(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  return sharedRateLimitStrict(store, key, limit, windowSeconds);
}

/**
 * rateLimitStrict for a caller that must tell a refusal from a broken limiter:
 * "open" means the hit was counted and the call may run.
 */
export async function rateLimitStrictState(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitState> {
  let failed = false;
  const watched: RateLimitStore = {
    hit: (...args) =>
      store.hit(...args).catch((err: unknown) => {
        failed = true;
        throw err;
      }),
  };
  const allowed = await sharedRateLimitStrict(
    watched,
    key,
    limit,
    windowSeconds,
  );
  if (failed) return "error";
  return allowed ? "open" : "full";
}
