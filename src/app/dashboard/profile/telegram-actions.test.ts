import { describe, it, expect, vi, beforeEach } from "vitest";

const { getUser, rateLimit, mintTelegramDeepLink, unlinkTelegram, ...test } =
  vi.hoisted(() => ({
    rateLimitStrict: vi.fn(),
    sendTelegramTest: vi.fn(),
    getUser: vi.fn(),
    rateLimit: vi.fn(),
    mintTelegramDeepLink: vi.fn(),
    unlinkTelegram: vi.fn(),
  }));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ auth: { getUser } }),
}));
vi.mock("@/lib/rate-limit", () => ({
  rateLimit,
  rateLimitStrict: test.rateLimitStrict,
}));
vi.mock("@/lib/merqo/vendor-telegram", () => ({
  mintTelegramDeepLink,
  unlinkTelegram,
  sendTelegramTest: test.sendTelegramTest,
}));
vi.mock("@merqo/ui", () => ({ qrSvg: async () => "<svg/>" }));

import {
  connectTelegram,
  disconnectTelegram,
  sendTestTelegram,
} from "./telegram-actions";

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "v1" } } });
  rateLimit.mockResolvedValue(true);
  mintTelegramDeepLink.mockResolvedValue("https://t.me/bot?start=t");
  unlinkTelegram.mockResolvedValue(true);
  test.rateLimitStrict.mockResolvedValue(true);
  test.sendTelegramTest.mockResolvedValue("sent");
});

describe("signed out", () => {
  it("neither mints nor unlinks", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await connectTelegram()).success).toBe(false);
    expect((await disconnectTelegram()).success).toBe(false);
    expect(mintTelegramDeepLink).not.toHaveBeenCalled();
    expect(unlinkTelegram).not.toHaveBeenCalled();
  });
});

describe("connectTelegram", () => {
  it("returns the session vendor's link and its QR", async () => {
    expect(await connectTelegram()).toEqual({
      success: true,
      deepLink: "https://t.me/bot?start=t",
      qrSvgMarkup: "<svg/>",
    });
    expect(mintTelegramDeepLink).toHaveBeenCalledExactlyOnceWith("v1");
    expect(rateLimit).toHaveBeenCalledWith("telegram-link:v1", 5, 60);
  });

  it("is rate limited before merqo is asked", async () => {
    rateLimit.mockResolvedValue(false);
    expect((await connectTelegram()).success).toBe(false);
    expect(mintTelegramDeepLink).not.toHaveBeenCalled();
  });

  it("fails when no token can be made", async () => {
    mintTelegramDeepLink.mockResolvedValue(null);
    expect((await connectTelegram()).success).toBe(false);
  });
});

describe("disconnectTelegram", () => {
  it("unlinks the session vendor", async () => {
    expect((await disconnectTelegram()).success).toBe(true);
    expect(unlinkTelegram).toHaveBeenCalledExactlyOnceWith("v1");
  });

  it("reports a failed unlink", async () => {
    unlinkTelegram.mockResolvedValue(false);
    expect((await disconnectTelegram()).success).toBe(false);
  });
});

describe("sendTestTelegram", () => {
  it("sends nothing when signed out", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await sendTestTelegram()).success).toBe(false);
    expect(test.sendTelegramTest).not.toHaveBeenCalled();
  });

  it("is rate limited before merqo is asked", async () => {
    test.rateLimitStrict.mockResolvedValue(false);
    expect(await sendTestTelegram()).toEqual({
      success: false,
      error: "Too many test messages. Try again in an hour.",
    });
    expect(test.sendTelegramTest).not.toHaveBeenCalled();
  });

  it.each(["sent", "not_linked", "failed"])(
    "reports %s for the session vendor",
    async (result) => {
      test.sendTelegramTest.mockResolvedValue(result);
      expect(await sendTestTelegram()).toEqual({ success: true, result });
      expect(test.sendTelegramTest).toHaveBeenCalledExactlyOnceWith("v1");
      expect(test.rateLimitStrict).toHaveBeenCalledWith(
        "telegram-test:v1",
        5,
        3600,
      );
    },
  );
});
