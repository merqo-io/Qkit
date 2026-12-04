import { beforeEach, describe, expect, it, vi } from "vitest";
import { subscribeReadyEmail } from "./email-actions";

const {
  fromMock,
  upsertMock,
  inMock,
  rateLimitMock,
  configuredMock,
  originMock,
  state,
} = vi.hoisted(() => ({
  fromMock: vi.fn(),
  upsertMock: vi.fn(),
  inMock: vi.fn(),
  rateLimitMock: vi.fn(),
  configuredMock: vi.fn(),
  originMock: vi.fn(),
  state: {
    order: { data: { id: "o1" }, error: null } as {
      data: unknown;
      error: { message: string } | null;
    },
    upsertError: null as { message: string } | null,
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => Promise.resolve({ from: fromMock }),
}));
vi.mock("@/lib/rate-limit", () => ({
  rateLimitStrict: (...args: unknown[]) => rateLimitMock(...args),
  clientIp: () => "203.0.113.9",
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));
vi.mock("@/lib/email/resend", () => ({
  emailConfigured: () => configuredMock(),
}));
vi.mock("@/lib/request-origin", () => ({
  requestOrigin: () => originMock(),
}));

const BOOTH = "22222222-2222-4222-8222-222222222222";
const TOKEN = "33333333-3333-4333-8333-333333333333";
const input = {
  boothId: BOOTH,
  orderNumber: "0007",
  token: TOKEN,
  email: " ada@example.com ",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.order = { data: { id: "o1" }, error: null };
  state.upsertError = null;
  configuredMock.mockReturnValue(true);
  rateLimitMock.mockResolvedValue(true);
  originMock.mockResolvedValue("https://qkit.merqo.io");
  fromMock.mockImplementation((table: string) => {
    if (table === "orders") {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.in = (...args: unknown[]) => {
        inMock(...args);
        return chain;
      };
      chain.maybeSingle = () => Promise.resolve(state.order);
      return chain;
    }
    return {
      upsert: (...args: unknown[]) => {
        upsertMock(...args);
        return Promise.resolve({ error: state.upsertError });
      },
    };
  });
});

describe("subscribeReadyEmail", () => {
  it("upserts the trimmed address with the order link", async () => {
    expect(await subscribeReadyEmail(input)).toEqual({ ok: true });
    expect(upsertMock).toHaveBeenCalledWith(
      {
        order_id: "o1",
        email: "ada@example.com",
        link_url: `https://qkit.merqo.io/order/${BOOTH}/0007?t=${TOKEN}`,
      },
      { onConflict: "order_id" },
    );
    expect(inMock).toHaveBeenCalledWith("status", [
      "pending",
      "confirmed",
      "preparing",
    ]);
  });

  it("stores a null link when the origin is unknown", async () => {
    originMock.mockResolvedValue(null);
    await subscribeReadyEmail(input);
    expect(upsertMock.mock.calls[0][0]).toMatchObject({ link_url: null });
  });

  it("rejects an invalid address", async () => {
    expect(await subscribeReadyEmail({ ...input, email: "nope" })).toEqual({
      ok: false,
      error: "invalid_email",
    });
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it("reports not_found for malformed order input", async () => {
    expect(await subscribeReadyEmail({ ...input, token: "bad" })).toEqual({
      ok: false,
      error: "not_found",
    });
  });

  it("reports not_found for a wrong token or a finished order", async () => {
    state.order = { data: null, error: null };
    expect(await subscribeReadyEmail(input)).toEqual({
      ok: false,
      error: "not_found",
    });
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it("is unavailable when email is not configured", async () => {
    configuredMock.mockReturnValue(false);
    expect(await subscribeReadyEmail(input)).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("keys the limiter on the client IP and order, never the token", async () => {
    await subscribeReadyEmail(input);
    const keys = rateLimitMock.mock.calls.map((c) => String(c[0]));
    expect(keys).toEqual([
      "ready-email:203.0.113.9",
      `ready-email-order:${BOOTH}:0007`,
    ]);
    expect(keys.join("")).not.toContain(TOKEN);
  });

  it("is unavailable when rate limited", async () => {
    rateLimitMock.mockResolvedValue(false);
    expect(await subscribeReadyEmail(input)).toEqual({
      ok: false,
      error: "unavailable",
    });
  });

  it("is unavailable on a lookup error", async () => {
    state.order = { data: null, error: { message: "boom" } };
    expect(await subscribeReadyEmail(input)).toEqual({
      ok: false,
      error: "unavailable",
    });
  });

  it("is unavailable on an upsert error", async () => {
    state.upsertError = { message: "boom" };
    expect(await subscribeReadyEmail(input)).toEqual({
      ok: false,
      error: "unavailable",
    });
  });

  it("never throws", async () => {
    fromMock.mockImplementation(() => {
      throw new Error("down");
    });
    expect(await subscribeReadyEmail(input)).toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});
