import { weakPasswordMessage } from "@merqo/ui";

export { weakPasswordMessage };

export const PASSWORD_REQUIREMENTS_HINT =
  "Use at least 8 characters, with a lowercase letter, an uppercase letter, a number and a symbol.";

const SAME_PASSWORD_MESSAGE =
  "That is already your password. Choose a different one.";

export type WeakPasswordInput = {
  reasons?: readonly string[];
  message?: string;
};

/** Toast text for a signup or password-update error: friendly if weak or unchanged, else the given fallback. The server message is returned only if the caller passes it as that fallback. */
export function passwordErrorToast(
  error: { code?: string; message: string } & WeakPasswordInput,
  fallback: string,
): string {
  if (error.code === "weak_password") return weakPasswordMessage(error);
  if (error.code === "same_password") return SAME_PASSWORD_MESSAGE;
  return fallback;
}
