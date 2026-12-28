import { describe, expect, it } from "vitest";
import { staleNotice, statusCopy } from "./order-status-copy";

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

describe("statusCopy for cancelled orders", () => {
  const base = {
    needsArrival: false,
    awaitingPayment: false,
    paymentSent: false,
  };

  it("says an expired order was not accepted in time", () => {
    const copy = statusCopy("cancelled", { ...base, cancelReason: "expired" });
    expect(copy.headline).toBe("This order was not accepted in time");
    expect(copy.detail).toMatch(/order again/);
  });

  it("says a no-show order was marked not collected", () => {
    expect(
      statusCopy("cancelled", { ...base, cancelReason: "no_show" }).headline,
    ).toBe("This order was marked not collected");
  });

  it("says an unpaid order's payment was not completed", () => {
    expect(
      statusCopy("cancelled", { ...base, cancelReason: "unpaid" }).headline,
    ).toBe("Payment was not completed");
  });

  it.each([undefined, null, "vendor"] as const)(
    "keeps the generic copy for reason %s",
    (cancelReason) => {
      expect(statusCopy("cancelled", { ...base, cancelReason }).headline).toBe(
        "This order was cancelled",
      );
    },
  );

  it("keeps the refund line when the customer already sent payment", () => {
    expect(
      statusCopy("cancelled", {
        ...base,
        paymentSent: true,
        cancelReason: "no_show",
      }).detail,
    ).toMatch(/refund/);
  });
});

describe("statusCopy while an arrival booth waits", () => {
  const waiting = (arrivalMethod: "tap" | "qr_scan" | "unknown") =>
    statusCopy("pending", {
      needsArrival: true,
      awaitingPayment: false,
      paymentSent: false,
      arrivalMethod,
    });

  it("asks a tap booth's customer to tap", () => {
    expect(waiting("tap").headline).toBe("Tap when you're at the counter");
  });

  it("promises a staff check-in only at a counter-scan booth", () => {
    expect(waiting("qr_scan").detail).toMatch(/they can check you in/);
    expect(waiting("unknown").detail).not.toMatch(/check you in/);
    expect(waiting("unknown").detail).toMatch(/reload this page/);
    expect(waiting("unknown").detail).toMatch(/ask the staff for help/i);
  });
});
