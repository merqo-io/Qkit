import { authErrorMessage, type LoginErrorContext } from "@merqo/ui";

export const CONNECT_ERROR = "Could not connect. Try again.";
export const WRONG_CREDENTIALS = "Wrong email or password.";

// Shorter than the shared invalid_credentials line, which also points at
// password reset; the login page already shows that link.
const OPTIONS = {
  overrides: { invalid_credentials: WRONG_CREDENTIALS },
} as const;

/**
 * Safe vendor copy for a Supabase auth error object. The raw message is
 * classified but never shown.
 */
export function mapAuthErrorObject(
  error: unknown,
  context: LoginErrorContext,
): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "userMessage" in error &&
    typeof error.userMessage === "string"
  ) {
    return error.userMessage;
  }
  return authErrorMessage(error, context, OPTIONS);
}

/** Safe copy for a string result or a thrown error's code or message. */
export function mapAuthError(raw: string, context: LoginErrorContext): string {
  return authErrorMessage({ code: raw, message: raw }, context, OPTIONS);
}

/** Wraps our own validation copy so it passes through `mapAuthErrorObject`. */
export function validationError(userMessage: string) {
  return { error: { userMessage } };
}
