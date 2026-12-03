import { describe, expect, it } from "vitest";

import { mapAuthError, mapAuthErrorObject } from "./auth-errors";

describe("mapAuthErrorObject", () => {
  it("maps known codes and statuses and never echoes the message", () => {
    expect(
      mapAuthErrorObject(
        { code: "email_not_confirmed", message: "raw" },
        "signin",
      ),
    ).toMatch(/Confirm your email/);
    expect(
      mapAuthErrorObject({ status: 429, message: "raw" }, "signin"),
    ).toMatch(/Too many attempts/);
    expect(mapAuthErrorObject({ message: "raw secret" }, "reset")).toBe(
      "Could not send the reset link. Try again.",
    );
    expect(mapAuthErrorObject("raw secret", "signup")).toBe(
      "Could not create your account. Try again.",
    );
  });
});

describe("mapAuthError", () => {
  it("maps known strings and hides unknown ones", () => {
    expect(mapAuthError("Invalid login credentials", "signin")).toBe(
      "Wrong email or password.",
    );
    expect(mapAuthError("anything else", "oauth")).toBe(
      "Could not sign in with Google. Try again.",
    );
  });
});
