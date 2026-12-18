import { weakPasswordMessage } from "@merqo/ui";

export { weakPasswordMessage };

export const PASSWORD_REQUIREMENTS_HINT =
  "Use at least 8 characters, with a lowercase letter, an uppercase letter, a number and a symbol.";

export type WeakPasswordInput = {
  reasons?: readonly string[];
  message?: string;
};

/** Toast text for a signup or password-update error: friendly if weak, else the given safe fallback. The server message is never returned. */
export function passwordErrorToast(
  error: { code?: string; message: string } & WeakPasswordInput,
  fallback: string,
): string {
  return error.code === "weak_password" ? weakPasswordMessage(error) : fallback;
}
