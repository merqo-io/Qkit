import { describe, expect, it, vi } from "vitest";
import {
  PAY_CODE_ALPHABET,
  PAY_CODE_LENGTH,
  buildPaymentReference,
  isPayCode,
  matchesReference,
  parseReferenceQuery,
  paymentReferenceForOrder,
} from "./payment-reference";

const PATTERN = /^[A-Z0-9-]{1,25}$/;

describe("buildPaymentReference", () => {
  it("joins the shown number and the SGT day", () => {
    expect(buildPaymentReference("007", "2026-12-18T03:00:00Z")).toBe(
      "007-18DEC",
    );
  });

  it("uses the Singapore date across the UTC midnight boundary", () => {
    expect(buildPaymentReference("007", "2026-12-17T16:30:00Z")).toBe(
      "007-18DEC",
    );
    expect(buildPaymentReference("007", "2026-12-17T15:59:00Z")).toBe(
      "007-17DEC",
    );
  });

  it("zero-pads the day", () => {
    expect(buildPaymentReference("12", "2026-03-04T03:00:00Z")).toBe(
      "12-04MAR",
    );
  });

  it("strips characters outside A-Z and 0-9 and upper-cases", () => {
    const ref = buildPaymentReference(" a#12 ", "2026-12-18T03:00:00Z");
    expect(ref).toBe("A12-18DEC");
    expect(ref).toMatch(PATTERN);
  });

  it("returns null for an empty number or a bad date", () => {
    expect(buildPaymentReference("", "2026-12-18T03:00:00Z")).toBeNull();
    expect(buildPaymentReference("###", "2026-12-18T03:00:00Z")).toBeNull();
    expect(buildPaymentReference(null, "2026-12-18T03:00:00Z")).toBeNull();
    expect(buildPaymentReference("007", "not a date")).toBeNull();
  });

  it("returns null when the result would exceed 25 characters", () => {
    expect(
      buildPaymentReference("1".repeat(20), "2026-12-18T03:00:00Z"),
    ).toBeNull();
    expect(
      buildPaymentReference("1".repeat(19), "2026-12-18T03:00:00Z"),
    ).toHaveLength(25);
  });
});

function fakeSupabase(boardSettings: unknown, baselines: unknown[] = []) {
  return {
    from: (table: string) => {
      const node: Record<string, unknown> = {};
      node.select = () => node;
      node.eq = () => node;
      node.order = () => node;
      node.maybeSingle = () =>
        Promise.resolve({ data: { board_settings: boardSettings } });
      node.then = (res: (v: unknown) => unknown) =>
        res({ data: table === "vendors" ? [] : baselines, error: null });
      return node;
    },
  } as never;
}

describe("paymentReferenceForOrder", () => {
  it("uses the raw number when daily reset is off", async () => {
    const supabase = fakeSupabase({ daily_order_number_reset: false });
    expect(
      await paymentReferenceForOrder(supabase, "b", "v", {
        orderNumber: "0042",
        createdAt: "2026-12-18T03:00:00Z",
      }),
    ).toBe("0042-18DEC");
  });

  it("returns null for an order that has no number yet", async () => {
    expect(
      await paymentReferenceForOrder(fakeSupabase(null), "b", "v", {
        orderNumber: null,
        createdAt: "2026-12-18T03:00:00Z",
      }),
    ).toBeNull();
  });

  it("falls back to the raw number when the lookup throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const supabase = {
      from: () => {
        throw new Error("down");
      },
    } as never;
    expect(
      await paymentReferenceForOrder(supabase, "b", "v", {
        orderNumber: "0042",
        createdAt: "2026-12-18T03:00:00Z",
      }),
    ).toBe("0042-18DEC");
  });
});

describe("pay codes", () => {
  it("uses 4 letters without I, O or digits", () => {
    expect(PAY_CODE_LENGTH).toBe(4);
    expect(PAY_CODE_ALPHABET).toMatch(/^[A-Z]{24}$/);
    expect(PAY_CODE_ALPHABET).not.toMatch(/[IO0-9]/);
    expect(isPayCode("KTQD")).toBe(true);
    for (const bad of ["KTQ", "KTQDA", "KTQI", "KT0D", "ktqd", null])
      expect(isPayCode(bad)).toBe(false);
  });

  it("builds the reference from the code when the order has no number", async () => {
    expect(
      await paymentReferenceForOrder(fakeSupabase(null), "b", "v", {
        orderNumber: null,
        payCode: "KTQD",
        createdAt: "2026-12-17T16:30:00Z",
      }),
    ).toBe("KTQD-18DEC");
  });

  it("prefers the number once the order has one", async () => {
    expect(
      await paymentReferenceForOrder(
        fakeSupabase({ daily_order_number_reset: false }),
        "b",
        "v",
        {
          orderNumber: "0042",
          payCode: "KTQD",
          createdAt: "2026-12-18T03:00:00Z",
        },
      ),
    ).toBe("0042-18DEC");
  });

  it("ignores a malformed code", async () => {
    expect(
      await paymentReferenceForOrder(fakeSupabase(null), "b", "v", {
        orderNumber: null,
        payCode: "KT1D",
        createdAt: "2026-12-18T03:00:00Z",
      }),
    ).toBeNull();
  });

  it("matches a code reference on its own SGT day only", () => {
    const ref = parseReferenceQuery("ktqd-18dec");
    expect(ref).not.toBeNull();
    if (!ref) return;
    expect(matchesReference(ref, null, "2026-12-17T16:30:00Z", "KTQD")).toBe(
      true,
    );
    expect(matchesReference(ref, null, "2026-12-17T10:00:00Z", "KTQD")).toBe(
      false,
    );
    expect(matchesReference(ref, null, "2026-12-18T03:00:00Z", "ABCD")).toBe(
      false,
    );
  });
});

describe("parseReferenceQuery", () => {
  it.each(["007-18DEC", "007-18dec", "#007 18DEC", "007 - 18dec"])(
    "reads %s",
    (q) => {
      expect(parseReferenceQuery(q)).toEqual({
        number: "007",
        day: 18,
        month: 12,
      });
    },
  );

  it("accepts a one-digit day", () => {
    expect(parseReferenceQuery("12-4mar")).toEqual({
      number: "12",
      day: 4,
      month: 3,
    });
  });

  it.each(["", "007", "kopi", "007-18XYZ", "007-45DEC", "18dec", "4.50"])(
    "ignores %s",
    (q) => {
      expect(parseReferenceQuery(q)).toBeNull();
    },
  );
});

describe("matchesReference", () => {
  const ref = { number: "7", day: 18, month: 12 };

  it("compares the number numerically and the date on the SGT calendar", () => {
    expect(matchesReference(ref, "007", "2026-12-17T16:30:00Z")).toBe(true);
  });

  it("does not match the same number on a different day", () => {
    expect(matchesReference(ref, "007", "2026-12-17T10:00:00Z")).toBe(false);
    expect(matchesReference(ref, "007", "2026-11-18T03:00:00Z")).toBe(false);
  });

  it("does not match another number or a missing one", () => {
    expect(matchesReference(ref, "008", "2026-12-18T03:00:00Z")).toBe(false);
    expect(matchesReference(ref, null, "2026-12-18T03:00:00Z")).toBe(false);
  });
});
