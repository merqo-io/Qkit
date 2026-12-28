import {
  rateLimitState,
  rateLimitStrict,
  rateLimitStrictState,
  type RateLimitState,
} from "@/lib/rate-limit";

const KEY = "paykit-background-lookup";
const LIMIT = 60;
const WINDOW_SECONDS = 60;

// One cap across all vendors: PayKit limits by IP, so background lookups must
// leave room for callbacks, claims and cancels. A limiter error refuses.
export function takeBackgroundLookup(): Promise<boolean> {
  return rateLimitStrict(KEY, LIMIT, WINDOW_SECONDS);
}

// The same cap for the unpaid cancel, which has to tell a cap used up from a
// limiter that is broken.
export function takeBackgroundLookupState(): Promise<RateLimitState> {
  return rateLimitStrictState(KEY, LIMIT, WINDOW_SECONDS);
}

export function backgroundLookupState(): Promise<RateLimitState> {
  return rateLimitState(KEY, LIMIT, WINDOW_SECONDS);
}

// Walk-ups and completed orders have nobody waiting, so their share of the cap
// is held down to leave the rest for open QR orders.
export function takeLateBackgroundLookup(): Promise<boolean> {
  return rateLimitStrict("paykit-background-late", 15, WINDOW_SECONDS);
}
