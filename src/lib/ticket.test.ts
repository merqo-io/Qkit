import { describe, expect, it } from "vitest";
import {
  buildOptionCodes,
  optionCodeKey,
  suggestOptionCode,
  ticketAttention,
  ticketOptions,
} from "./ticket";

const MENU = [
  {
    id: "kopi",
    option_groups: [
      {
        label: "Sugar",
        choices: [
          { label: "Normal" },
          { label: "Less sugar", code: "LS" },
          { label: "No sugar", code: " NS " },
        ],
      },
      {
        label: "Ice",
        choices: [{ label: "Normal" }, { label: "Less ice", code: "" }],
      },
    ],
  },
  { id: "milo", option_groups: null },
  { id: "teh" },
];

describe("buildOptionCodes", () => {
  it("collects only the choices that carry a code, trimmed", () => {
    expect(buildOptionCodes(MENU)).toEqual({
      [optionCodeKey("kopi", "Sugar", "Less sugar")]: "LS",
      [optionCodeKey("kopi", "Sugar", "No sugar")]: "NS",
    });
  });

  it("keeps two items apart even when they reuse a group and choice", () => {
    const codes = buildOptionCodes([
      {
        id: "a",
        option_groups: [
          { label: "Size", choices: [{ label: "Large", code: "L" }] },
        ],
      },
      {
        id: "b",
        option_groups: [
          { label: "Size", choices: [{ label: "Large", code: "XL" }] },
        ],
      },
    ]);
    expect(codes[optionCodeKey("a", "Size", "Large")]).toBe("L");
    expect(codes[optionCodeKey("b", "Size", "Large")]).toBe("XL");
  });
});

describe("ticketOptions", () => {
  const codes = buildOptionCodes(MENU);

  it("prints the vendor's code where one is set and the choice in full where not", () => {
    expect(
      ticketOptions(
        {
          menuItemId: "kopi",
          options: [
            { group: "Sugar", choice: "Less sugar" },
            { group: "Ice", choice: "Less ice" },
          ],
        },
        codes,
      ),
    ).toEqual(["LS", "Less ice"]);
  });

  it("names the group when two options would print the same text", () => {
    expect(
      ticketOptions(
        {
          menuItemId: "kopi",
          options: [
            { group: "Sugar", choice: "Normal" },
            { group: "Ice", choice: "Normal" },
          ],
        },
        codes,
      ),
    ).toEqual(["Sugar Normal", "Ice Normal"]);
  });

  it("prints choices in full with no codes at all", () => {
    expect(
      ticketOptions({
        menuItemId: "kopi",
        options: [{ group: "Sugar", choice: "Less sugar" }],
      }),
    ).toEqual(["Less sugar"]);
  });

  it("is empty for an item with no options", () => {
    expect(ticketOptions({ menuItemId: "milo" }, codes)).toEqual([]);
    expect(ticketOptions({ menuItemId: "milo", options: null })).toEqual([]);
  });
});

describe("suggestOptionCode", () => {
  it("takes the initial of each word", () => {
    expect(suggestOptionCode("Less sugar")).toBe("LS");
    expect(suggestOptionCode("Hot")).toBe("H");
    expect(suggestOptionCode("oat milk")).toBe("OM");
  });

  it("keeps a number whole, since the number is the point", () => {
    expect(suggestOptionCode("25 percent")).toBe("25");
    expect(suggestOptionCode("Sugar 50%")).toBe("50");
  });

  it("ignores punctuation and never runs past the code limit", () => {
    expect(suggestOptionCode("O (black)")).toBe("OB");
    expect(suggestOptionCode("a b c d e f g h")).toBe("ABCDEF");
    expect(suggestOptionCode("   ")).toBe("");
  });
});

describe("ticketAttention", () => {
  const live = {
    status: "preparing" as const,
    paymentStatus: "not_required" as const,
    printStatus: "printed",
    printStatusUpdatedAt: null as string | null,
    nowMs: null as number | null,
    overtaken: false,
  };
  const NOW = Date.parse("2026-01-01T12:00:00Z");
  const queuedAgo = (ms: number) => ({
    ...live,
    printStatus: "queued",
    printStatusUpdatedAt: new Date(NOW - ms).toISOString(),
    nowMs: NOW,
  });

  it("is quiet for an ordinary ticket", () => {
    expect(ticketAttention(live)).toBeNull();
    expect(ticketAttention({ ...live, paymentStatus: "confirmed" })).toBeNull();
  });

  it("puts a payment to check above everything else", () => {
    expect(
      ticketAttention({
        ...live,
        paymentStatus: "claimed",
        printStatus: "failed",
        overtaken: true,
      })?.kind,
    ).toBe("payment_claimed");
  });

  it("ranks a failed label above an order nobody marked", () => {
    expect(
      ticketAttention({ ...live, printStatus: "failed", overtaken: true })
        ?.kind,
    ).toBe("print_failed");
  });

  it("ranks an order nobody marked above a payment not made yet", () => {
    expect(
      ticketAttention({ ...live, overtaken: true, paymentStatus: "pending" })
        ?.kind,
    ).toBe("overtaken");
    expect(ticketAttention({ ...live, paymentStatus: "pending" })?.kind).toBe(
      "unpaid",
    );
  });

  it("warns when a label has been queued over 2 minutes", () => {
    expect(ticketAttention(queuedAgo(3 * 60_000))).toEqual({
      kind: "print_stuck",
      label: "Label not printed yet",
      tone: "heads_up",
    });
  });

  it("stays quiet for a label queued under 2 minutes", () => {
    expect(ticketAttention(queuedAgo(60_000))).toBeNull();
  });

  it("stays quiet before mount or without a queued time", () => {
    expect(
      ticketAttention({ ...queuedAgo(5 * 60_000), nowMs: null }),
    ).toBeNull();
    expect(
      ticketAttention({ ...queuedAgo(5 * 60_000), printStatusUpdatedAt: null }),
    ).toBeNull();
  });

  it("ranks stuck below failed and a claimed payment, above the rest", () => {
    const stuck = queuedAgo(5 * 60_000);
    expect(ticketAttention({ ...stuck, paymentStatus: "claimed" })?.kind).toBe(
      "payment_claimed",
    );
    expect(ticketAttention({ ...stuck, printStatus: "failed" })?.kind).toBe(
      "print_failed",
    );
    expect(
      ticketAttention({ ...stuck, overtaken: true, paymentStatus: "pending" })
        ?.kind,
    ).toBe("print_stuck");
  });

  it("warns when a Ready order has waited too long for its customer", () => {
    const ready = {
      ...live,
      status: "ready" as const,
      nowMs: NOW,
      readyAt: new Date(NOW - 9 * 60_000).toISOString(),
      readyStaleMin: 8,
    };
    expect(ticketAttention(ready)).toEqual({
      kind: "ready_too_long",
      label: "Ready 9m, not collected",
      tone: "heads_up",
    });
    expect(ticketAttention({ ...ready, readyStaleMin: 10 })).toBeNull();
  });

  it("flags a failed label as a problem that offers a reprint", () => {
    expect(ticketAttention({ ...live, printStatus: "failed" })).toMatchObject({
      tone: "problem",
      detail: "Tap to reprint",
    });
  });

  it("colours a payment to check as money", () => {
    expect(ticketAttention({ ...live, paymentStatus: "claimed" })?.tone).toBe(
      "money",
    );
  });

  it("says nothing once the order is over", () => {
    for (const status of ["completed", "cancelled"] as const) {
      expect(
        ticketAttention({
          ...live,
          status,
          paymentStatus: "claimed",
          printStatus: "failed",
          overtaken: true,
        }),
      ).toBeNull();
      expect(ticketAttention({ ...queuedAgo(5 * 60_000), status })).toBeNull();
    }
  });
});
