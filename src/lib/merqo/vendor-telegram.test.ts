import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { eq, del, from, schema } = vi.hoisted(() => {
  const eq = vi.fn();
  const del = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ delete: del }));
  const schema = vi.fn(() => ({ from }));
  return { eq, del, from, schema };
});
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: async () => ({ schema }),
}));

import {
  getTelegramLinkStatus,
  mintTelegramDeepLink,
  sendTelegramTest,
  unlinkTelegram,
} from "./vendor-telegram";

const fetchMock = vi.fn();
const reply = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("getTelegramLinkStatus", () => {
  it.each([
    [true, "linked"],
    [false, "unlinked"],
  ])("maps linked %s to %s", async (linked, expected) => {
    reply({ ok: true, linked });
    expect(await getTelegramLinkStatus("v1")).toBe(expected);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/api/merqo/vendor-connect-status");
    expect(JSON.parse(init.body)).toEqual({ vendor_id: "v1" });
  });

  it.each([
    ["a non-2xx answer", () => reply({ ok: true, linked: true }, 500)],
    ["a bad body", () => reply({ linked: true })],
    [
      "a body that is not JSON",
      () => fetchMock.mockResolvedValue(new Response("<html>")),
    ],
    ["a timeout", () => fetchMock.mockRejectedValue(new Error("timeout"))],
  ])("is unknown on %s", async (_, arrange) => {
    arrange();
    expect(await getTelegramLinkStatus("v1")).toBe("unknown");
  });
});

describe("mintTelegramDeepLink", () => {
  it("asks merqo for a qkit link", async () => {
    reply({ token: "t", deep_link: "https://t.me/bot?start=t" });
    expect(await mintTelegramDeepLink("v1")).toBe("https://t.me/bot?start=t");
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({
      vendor_id: "v1",
      kit_slug: "qkit",
    });
  });

  it("is null when merqo refuses", async () => {
    reply({}, 401);
    expect(await mintTelegramDeepLink("v1")).toBeNull();
  });
});

describe("unlinkTelegram", () => {
  it("deletes only that vendor's shared row", async () => {
    eq.mockResolvedValue({ error: null });
    expect(await unlinkTelegram("v1")).toBe(true);
    expect(schema).toHaveBeenCalledWith("merqo");
    expect(from).toHaveBeenCalledWith("vendor_telegram");
    expect(del).toHaveBeenCalledOnce();
    expect(eq).toHaveBeenCalledExactlyOnceWith("vendor_id", "v1");
  });

  it("reports a failed delete", async () => {
    eq.mockResolvedValue({ error: { message: "denied" } });
    expect(await unlinkTelegram("v1")).toBe(false);
  });
});

describe("sendTelegramTest", () => {
  it("posts the fixed message for the vendor", async () => {
    reply({ ok: true, sent: true });
    expect(await sendTelegramTest("v1")).toBe("sent");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/api/merqo/notify-vendor");
    expect(JSON.parse(init.body)).toEqual({
      vendor_id: "v1",
      message: "QKit test message. New order alerts will arrive in this chat.",
    });
  });

  it("says when the vendor is not connected", async () => {
    reply({ ok: true, sent: false, reason: "not_linked" });
    expect(await sendTelegramTest("v1")).toBe("not_linked");
  });

  it.each([
    [
      "a refused send",
      () => reply({ ok: true, sent: false, reason: "rejected" }),
    ],
    [
      "a failed lookup",
      () => reply({ ok: true, sent: false, reason: "lookup_failed" }),
    ],
    ["a non-2xx answer", () => reply({ ok: true, sent: true }, 500)],
    ["a bad body", () => reply({ ok: true })],
    ["a timeout", () => fetchMock.mockRejectedValue(new Error("timeout"))],
  ])("is failed on %s", async (_, arrange) => {
    arrange();
    expect(await sendTelegramTest("v1")).toBe("failed");
  });
});
