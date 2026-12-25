import { rateLimitStrict } from "@/lib/rate-limit";

const KEY = "paykit-background-lookup";
const LIMIT = 60;
const WINDOW_SECONDS = 60;

// One cap across all vendors: PayKit limits by IP, so background lookups must
// leave room for callbacks, claims and cancels. A limiter error refuses.
export function takeBackgroundLookup(): Promise<boolean> {
  return rateLimitStrict(KEY, LIMIT, WINDOW_SECONDS);
}

// Walk-ups and completed orders have nobody waiting, so their share of the cap
// is held down to leave the rest for open QR orders.
export function takeLateBackgroundLookup(): Promise<boolean> {
  return rateLimitStrict("paykit-background-late", 15, WINDOW_SECONDS);
}
