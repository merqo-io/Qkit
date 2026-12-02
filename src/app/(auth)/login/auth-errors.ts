import type { LoginErrorContext } from "@merqo/ui";

import { weakPasswordMessage } from "@/lib/weak-password";

const FALLBACK: Record<LoginErrorContext, string> = {
  signin: "Could not sign in. Try again.",
  signup: "Could not create your account. Try again.",
  oauth: "Could not sign in with Google. Try again.",
  reset: "Could not send the reset link. Try again.",
};

export const CONNECT_ERROR = "Could not connect. Try again.";
export const WRONG_CREDENTIALS = "Wrong email or password.";
export const EMAIL_NOT_CONFIRMED =
  "Confirm your email first. Check your inbox for the link.";
export const RATE_LIMITED = "Too many attempts. Wait a minute and try again.";

const CODE_COPY: Record<string, string> = {
  invalid_credentials: WRONG_CREDENTIALS,
  email_not_confirmed: EMAIL_NOT_CONFIRMED,
  over_request_rate_limit: RATE_LIMITED,
  over_email_send_rate_limit: RATE_LIMITED,
};

const RAW_COPY: Record<string, string> = {
  "Invalid login credentials": WRONG_CREDENTIALS,
  "Email not confirmed": EMAIL_NOT_CONFIRMED,
};

type ErrorShape = {
  code?: unknown;
  status?: unknown;
  reasons?: unknown;
  message?: unknown;
  userMessage?: unknown;
};

function isRecord(value: unknown): value is ErrorShape {
  return typeof value === "object" && value !== null;
}

function weakPasswordCopy(error: ErrorShape): string {
  const reasons = Array.isArray(error.reasons)
    ? error.reasons.filter((r): r is string => typeof r === "string")
    : undefined;
  return weakPasswordMessage({
    reasons,
    message: typeof error.message === "string" ? error.message : "",
  });
}

/**
 * Safe vendor copy for a Supabase auth error object. Only the error code,
 * status and weak-password reasons are read; the raw message is never shown.
 */
export function mapAuthErrorObject(
  error: unknown,
  context: LoginErrorContext,
): string {
  if (!isRecord(error)) return FALLBACK[context];
  if (typeof error.userMessage === "string") return error.userMessage;
  if (typeof error.code === "string") {
    if (error.code === "weak_password") return weakPasswordCopy(error);
    const known = CODE_COPY[error.code];
    if (known) return known;
  }
  if (error.status === 429) return RATE_LIMITED;
  return FALLBACK[context];
}

/** Safe copy for a string result or a thrown error's code or message. */
export function mapAuthError(raw: string, context: LoginErrorContext): string {
  return CODE_COPY[raw] ?? RAW_COPY[raw] ?? FALLBACK[context];
}

/** Wraps our own validation copy so it passes through `mapAuthErrorObject`. */
export function validationError(userMessage: string) {
  return { error: { userMessage } };
}
