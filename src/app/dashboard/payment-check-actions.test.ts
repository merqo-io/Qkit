import { beforeEach, describe, expect, it, vi } from "vitest";

const ORDER_ID = "3f2b8c1a-9d4e-4f6a-8b2c-1e5d7a9c0b3f";

const m = vi.hoisted(() => ({
  loadOwnOrder: vi.fn(),
  failWithIncident: vi.fn(),
  lookup: vi.fn(),
  evidence: vi.fn(),
  decision: vi.fn(),
  reconcile: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock("./order-action-helpers", () => ({
  loadOwnOrder: m.loadOwnOrder,
  failWithIncident: m.failWithIncident,
}));
vi.mock("@/lib/paykit/client", () => ({
  getCheckoutByOrderRef: m.lookup,
  getCheckoutEvidence: m.evidence,
  sendVendorDecision: m.decision,
}));
vi.mock("@/lib/paykit/reconcile", () => ({
  reconcileOrder: m.reconcile,
  matchesOrder: (
    held: { vendorId: string; amountCents: number },
    vendorId: string,
    total: number,
  ) => held.vendorId === vendorId && held.amountCents === total,
}));
vi.mock("@/lib/audit", () => ({ recordAudit: m.recordAudit }));

import { decidePayment, loadPaymentCheck } from "./payment-check-actions";

const order = {
  status: "pending",
  payment_status: "claimed",
  total_cents: 1150,
};
const held = {
  transactionId: "tx-secret",
  vendorId: "v1",
  amountCents: 1150,
  status: "claimed",
};

beforeEach(() => {
  vi.resetAllMocks();
  m.loadOwnOrder.mockResolvedValue({ order, userId: "v1" });
  m.failWithIncident.mockImplementation(
    (_a: string, _o: string, error: string) => ({ success: false, error }),
  );
  m.lookup.mockResolvedValue({ ok: true, data: held });
  m.evidence.mockResolvedValue({
    ok: true,
    data: {
      proofUrl: "https://x.example/p.png",
      amountMatch: true,
      acceptWarning: null,
    },
  });
  m.decision.mockResolvedValue({ ok: true, data: {} });
  m.reconcile.mockResolvedValue("confirmed");
});

const refused = [
  ["not signed in", () => ({ order: null, userId: null }), held],
  ["another vendor's order", () => ({ order: null, userId: "v2" }), held],
  [
    "a payment held for another vendor",
    () => ({ order, userId: "v1" }),
    { ...held, vendorId: "v2" },
  ],
  [
    "a payment for another amount",
    () => ({ order, userId: "v1" }),
    { ...held, amountCents: 100 },
  ],
] as const;

describe.each(refused)("refusal: %s", (_name, own, answer) => {
  beforeEach(() => {
    m.loadOwnOrder.mockResolvedValue(own());
    m.lookup.mockResolvedValue({ ok: true, data: answer });
  });

  it("loads nothing", async () => {
    const res = await loadPaymentCheck(ORDER_ID);
    expect(res.success).toBe(false);
    expect(m.evidence).not.toHaveBeenCalled();
    expect(m.reconcile).not.toHaveBeenCalled();
  });

  it("sends no decision", async () => {
    const res = await decidePayment(ORDER_ID, "confirm", "claimed");
    expect(res.success).toBe(false);
    expect(m.decision).not.toHaveBeenCalled();
    expect(m.recordAudit).not.toHaveBeenCalled();
  });
});

describe("loadPaymentCheck", () => {
  it("returns what the pop-up shows, without the transaction id", async () => {
    const res = await loadPaymentCheck(ORDER_ID);
    expect(res).toEqual({
      success: true,
      check: {
        state: "review",
        status: "claimed",
        amountCents: 1150,
        proofUrl: "https://x.example/p.png",
        amountMatch: true,
        warning: null,
      },
    });
    expect(JSON.stringify(res)).not.toContain("tx-secret");
  });

  it("rejects an id that is not a uuid before reading anything", async () => {
    expect((await loadPaymentCheck("nope")).success).toBe(false);
    expect(m.loadOwnOrder).not.toHaveBeenCalled();
  });

  it("applies an already confirmed payment and reports it", async () => {
    m.lookup.mockResolvedValue({
      ok: true,
      data: { ...held, status: "confirmed" },
    });
    expect(await loadPaymentCheck(ORDER_ID)).toEqual({
      success: true,
      check: { state: "accepted" },
    });
    expect(m.reconcile).toHaveBeenCalledWith(ORDER_ID, "v1");
    expect(m.evidence).not.toHaveBeenCalled();
  });

  it("does not call a cancelled order's confirmed payment accepted", async () => {
    m.loadOwnOrder.mockResolvedValue({
      order: { ...order, status: "cancelled" },
      userId: "v1",
    });
    m.lookup.mockResolvedValue({
      ok: true,
      data: { ...held, status: "confirmed" },
    });
    expect(await loadPaymentCheck(ORDER_ID)).toMatchObject({
      success: false,
      error: expect.stringContaining("Refund the customer"),
    });
    expect(m.reconcile).not.toHaveBeenCalled();
  });

  it.each([
    ["the lookup", () => m.lookup],
    ["the evidence", () => m.evidence],
  ])("hides PayKit's own error when %s fails", async (_name, call) => {
    call().mockResolvedValue({ ok: false, status: null, error: "ECONNRESET" });
    expect(await loadPaymentCheck(ORDER_ID)).toEqual({
      success: false,
      error: "Could not reach PayKit. Try again.",
    });
  });
});

describe("decidePayment", () => {
  it.each([
    ["confirm", "confirm_order_payment"],
    ["decline", "decline_order_payment"],
  ] as const)("sends %s, applies it and records it", async (choice, action) => {
    expect(await decidePayment(ORDER_ID, choice, "claimed")).toEqual({
      success: true,
      started: false,
    });
    expect(m.decision).toHaveBeenCalledWith("tx-secret", "v1", choice);
    expect(m.reconcile).toHaveBeenCalledWith(ORDER_ID, "v1");
    expect(m.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action, target_id: ORDER_ID }),
    );
  });

  it("says the order started only when it moved to preparing", async () => {
    m.loadOwnOrder
      .mockResolvedValueOnce({ order, userId: "v1" })
      .mockResolvedValueOnce({
        order: { ...order, status: "preparing" },
        userId: "v1",
      });
    expect(await decidePayment(ORDER_ID, "confirm", "claimed")).toEqual({
      success: true,
      started: true,
    });
  });

  it("asks for a refund when the order is cancelled mid-decision", async () => {
    m.loadOwnOrder
      .mockResolvedValueOnce({ order, userId: "v1" })
      .mockResolvedValueOnce({
        order: { ...order, status: "cancelled" },
        userId: "v1",
      });
    const res = await decidePayment(ORDER_ID, "confirm", "claimed");
    expect(res).toEqual({
      success: true,
      started: false,
      refund: expect.stringMatching(/was accepted.*cancelled.*Refund/),
    });
    expect(m.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "confirm_order_payment" }),
    );
  });

  it("counts the decision even when it cannot be applied yet", async () => {
    m.reconcile.mockResolvedValue("unknown");
    expect((await decidePayment(ORDER_ID, "confirm", "claimed")).success).toBe(
      true,
    );
  });

  it("asks for a reload on 409", async () => {
    m.decision.mockResolvedValue({ ok: false, status: 409, error: "nope" });
    expect(await decidePayment(ORDER_ID, "decline", "claimed")).toEqual({
      success: false,
      error: "The payment changed. Check it again.",
      changed: true,
    });
    expect(m.recordAudit).not.toHaveBeenCalled();
  });

  it.each([
    [404, "PayKit no longer has this payment."],
    [429, "Too many tries. Wait a moment and try again."],
    [503, "Could not reach PayKit. Try again."],
    [null, "Could not reach PayKit. Try again."],
  ])("words a %s refusal itself", async (status, error) => {
    m.decision.mockResolvedValue({ ok: false, status, error: "raw" });
    expect(await decidePayment(ORDER_ID, "confirm", "claimed")).toEqual({
      success: false,
      error,
    });
  });

  it("refuses to accept a cancelled order", async () => {
    m.loadOwnOrder.mockResolvedValue({
      order: { ...order, status: "cancelled" },
      userId: "v1",
    });
    const res = await decidePayment(ORDER_ID, "confirm", "claimed");
    expect(res).toMatchObject({
      success: false,
      error: expect.stringContaining("cancelled"),
    });
    expect(m.decision).not.toHaveBeenCalled();
  });

  it("does not decide on a claim the customer has since undone", async () => {
    m.lookup.mockResolvedValue({
      ok: true,
      data: { ...held, status: "pending" },
    });
    expect(await decidePayment(ORDER_ID, "confirm", "claimed")).toMatchObject({
      success: false,
      changed: true,
    });
    expect(m.decision).not.toHaveBeenCalled();
  });

  it("rejects a decision outside the two", async () => {
    const res = await decidePayment(ORDER_ID, "refund" as "confirm", "claimed");
    expect(res.success).toBe(false);
    expect(m.lookup).not.toHaveBeenCalled();
  });
});
