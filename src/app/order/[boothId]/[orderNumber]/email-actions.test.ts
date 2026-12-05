import { beforeEach, describe, expect, it, vi } from "vitest";
import { emailReceipt } from "./email-actions";

const { fromMock, rateLimitMock, configuredMock, sendMock, originMock, state } =
  vi.hoisted(() => ({
    fromMock: vi.fn(),
    rateLimitMock: vi.fn(),
    configuredMock: vi.fn(),
    sendMock: vi.fn(),
    originMock: vi.fn(),
    state: {
      order: { data: null, error: null } as {
        data: Record<string, unknown> | null;
        error: { message: string } | null;
      },
      booth: { data: { name: "Kopi Cart", vendor_id: "v1" } } as {
        data: unknown;
      },
    },
  }));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => Promise.resolve({ from: fromMock }),
}));
vi.mock("@/lib/rate-limit", () => ({
  rateLimitStrict: (...args: unknown[]) => rateLimitMock(...args),
  clientIp: () => "203.0.113.9",
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/email/resend", () => ({
  emailConfigured: () => configuredMock(),
  sendEmail: (...args: unknown[]) => sendMock(...args),
}));
vi.mock("@/lib/request-origin", () => ({
  requestOrigin: () => originMock(),
}));
vi.mock("@/lib/order-display", () => ({
  resolveOrderDisplay: async (
    _s: unknown,
    _b: string,
    _v: string,
    o: { orderNumber: string },
  ) => o.orderNumber,
}));

const BOOTH = "22222222-2222-4222-8222-222222222222";
const TOKEN = "33333333-3333-4333-8333-333333333333";
const input = {
  boothId: BOOTH,
  orderNumber: "0007",
  token: TOKEN,
  email: " ada@example.com ",
};

function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    order_number: "0007",
    customer_name: "Ada",
    items: [
      {
        menuItemId: "m1",
        name: "Kopi O",
        price_cents: 180,
        quantity: 2,
        options: [{ group: "Ice", choice: "Less" }],
      },
    ],
    status: "preparing",
    total_cents: 360,
    discount_label: null,
    discount_cents: 0,
    payment_status: "not_required",
    payment_method_kind: null,
    paid_at: null,
    created_at: "2026-12-01T04:00:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.order = { data: orderRow(), error: null };
  state.booth = { data: { name: "Kopi Cart", vendor_id: "v1" } };
  configuredMock.mockReturnValue(true);
  rateLimitMock.mockResolvedValue(true);
  sendMock.mockResolvedValue(true);
  originMock.mockResolvedValue("https://qkit.merqo.io");
  fromMock.mockImplementation((table: string) => {
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.maybeSingle = () =>
      Promise.resolve(table === "orders" ? state.order : state.booth);
    return chain;
  });
});

describe("emailReceipt", () => {
  it("sends the receipt to the trimmed address", async () => {
    expect(await emailReceipt(input)).toEqual({ ok: true });
    const message = sendMock.mock.calls[0][0];
    expect(message.to).toBe("ada@example.com");
    expect(message.subject).toBe("Your receipt from Kopi Cart (order #0007)");
    expect(message.text).toContain("2 x Kopi O");
    expect(message.text).toContain(
      `https://qkit.merqo.io/order/${BOOTH}/0007?t=${TOKEN}`,
    );
  });

  it.each(["pending", "confirmed", "preparing", "ready", "completed"])(
    "allows a %s order",
    async (status) => {
      state.order = { data: orderRow({ status }), error: null };
      expect(await emailReceipt(input)).toEqual({ ok: true });
    },
  );

  it("rejects an invalid address", async () => {
    expect(await emailReceipt({ ...input, email: "nope" })).toEqual({
      ok: false,
      error: "invalid_email",
    });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("reports not_found for malformed order input", async () => {
    expect(await emailReceipt({ ...input, token: "bad" })).toEqual({
      ok: false,
      error: "not_found",
    });
  });

  it("reports not_found for a wrong token", async () => {
    state.order = { data: null, error: null };
    expect(await emailReceipt(input)).toEqual({
      ok: false,
      error: "not_found",
    });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("reports not_found for a cancelled order", async () => {
    state.order = { data: orderRow({ status: "cancelled" }), error: null };
    expect(await emailReceipt(input)).toEqual({
      ok: false,
      error: "not_found",
    });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("reports not_found while the payment is still pending", async () => {
    state.order = {
      data: orderRow({ payment_status: "pending" }),
      error: null,
    };
    expect(await emailReceipt(input)).toEqual({
      ok: false,
      error: "not_found",
    });
  });

  it("is unavailable when email is not configured", async () => {
    configuredMock.mockReturnValue(false);
    expect(await emailReceipt(input)).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("keys the limiter on the client IP and order, never the token", async () => {
    await emailReceipt(input);
    const keys = rateLimitMock.mock.calls.map((c) => String(c[0]));
    expect(keys).toEqual([
      "receipt-email:203.0.113.9",
      `receipt-email-order:${BOOTH}:0007`,
    ]);
    expect(keys.join("")).not.toContain(TOKEN);
  });

  it("does not charge the per-order budget for a wrong token", async () => {
    state.order = { data: null, error: null };
    await emailReceipt(input);
    const keys = rateLimitMock.mock.calls.map((c) => String(c[0]));
    expect(keys).toEqual(["receipt-email:203.0.113.9"]);
  });

  it("reports rate_limited", async () => {
    rateLimitMock.mockResolvedValue(false);
    expect(await emailReceipt(input)).toEqual({
      ok: false,
      error: "rate_limited",
    });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("is unavailable when the send fails", async () => {
    sendMock.mockResolvedValue(false);
    expect(await emailReceipt(input)).toEqual({
      ok: false,
      error: "unavailable",
    });
  });

  it("is unavailable on a lookup error", async () => {
    state.order = { data: null, error: { message: "boom" } };
    expect(await emailReceipt(input)).toEqual({
      ok: false,
      error: "unavailable",
    });
  });

  it("never throws and never logs the address", async () => {
    sendMock.mockRejectedValue(new Error("down for ada@example.com"));
    expect(await emailReceipt(input)).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      "ada@example.com",
    );
  });
});
