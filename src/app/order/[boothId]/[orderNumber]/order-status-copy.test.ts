import { describe, expect, it } from "vitest";
import { staleNotice } from "./order-status-copy";

describe("staleNotice", () => {
  it("says nothing was ever read when there is no last-checked time", () => {
    expect(staleNotice(null)).toBe("No connection. Trying again.");
  });

  it("names the last-checked time in Singapore, not the device zone", () => {
    // 05:30Z is 1:30 pm in Singapore whatever zone the device is in.
    expect(staleNotice(Date.parse("2026-06-12T05:30:00Z"))).toBe(
      "No connection. Last checked 1:30 pm.",
    );
  });
});
