import { describe, expect, it } from "vitest";

import {
  mapAuthError,
  mapAuthErrorObject,
  validationError,
} from "./auth-errors";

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

describe("shared classification", () => {
  it("recognises provider messages and keeps qkit's own copy", () => {
    expect(
      mapAuthErrorObject({ message: "Invalid login credentials" }, "signin"),
    ).toBe("Wrong email or password.");
    expect(mapAuthErrorObject({ status: 429 }, "signin")).toBe(
      "Too many attempts. Wait a minute and try again.",
    );
  });

  it("maps a network failure to connection copy", () => {
    expect(
      mapAuthErrorObject({ message: "TypeError: Failed to fetch" }, "signin"),
    ).toMatch(/Check your connection/);
    expect(mapAuthError("Failed to fetch", "signin")).toMatch(
      /Check your connection/,
    );
  });

  it("maps a rate limit by status, code and message", () => {
    const copy = "Too many attempts. Wait a minute and try again.";
    expect(mapAuthErrorObject({ status: 429, message: "raw" }, "signup")).toBe(
      copy,
    );
    expect(mapAuthError("over_request_rate_limit", "signin")).toBe(copy);
  });

  it("builds weak-password copy from the reasons", () => {
    expect(
      mapAuthErrorObject(
        { code: "weak_password", reasons: ["pwned"], message: "raw" },
        "signup",
      ),
    ).toMatch(/data breach/);
  });

  it("lets validation copy through untouched", () => {
    expect(
      mapAuthErrorObject(validationError("Enter an email.").error, "signin"),
    ).toBe("Enter an email.");
  });
});
