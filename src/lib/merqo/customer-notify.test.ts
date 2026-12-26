import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import {
  getCustomerConnectStatus,
  mintCustomerConnectToken,
  notifyCustomer,
  notifyVendor,
} from "./customer-notify";

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  process.env.MERQO_BASE_URL = "https://merqo.example";
  process.env.MERQO_CUSTOMER_SECRET = "test-secret";
});

afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...ORIGINAL_ENV };
});

describe("mintCustomerConnectToken", () => {
  it("posts the right body/headers and returns the parsed token+deep_link on 2xx", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          token: "tok123",
          deep_link: "https://t.me/bot?start=tok123",
        }),
        { status: 200 },
      ),
    );

    const result = await mintCustomerConnectToken("v1", "qkit", "qkit:o1");

    expect(result).toEqual({
      token: "tok123",
      deep_link: "https://t.me/bot?start=tok123",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://merqo.example/api/merqo/customer-connect-token");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer test-secret",
      "content-type": "application/json",
    });
    expect(JSON.parse(init?.body as string)).toEqual({
      vendor_id: "v1",
      kit_slug: "qkit",
      notify_ref: "qkit:o1",
    });
  });

  it("returns null on a non-2xx response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "nope" }), { status: 401 }),
    );
    const result = await mintCustomerConnectToken("v1", "qkit", "qkit:o1");
    expect(result).toBeNull();
  });

  it("returns null on a timeout/network error", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network"));
    const result = await mintCustomerConnectToken("v1", "qkit", "qkit:o1");
    expect(result).toBeNull();
  });
});

describe("getCustomerConnectStatus", () => {
  it("posts the right body and returns connected true", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ connected: true }), { status: 200 }),
      );
    await expect(getCustomerConnectStatus("v1", "qkit:o1")).resolves.toBe(true);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://merqo.example/api/merqo/customer-connect-status");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer test-secret",
    });
    expect(JSON.parse(init?.body as string)).toEqual({
      vendor_id: "v1",
      notify_ref: "qkit:o1",
    });
  });

  it("returns false when merqo says not connected", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ connected: false }), { status: 200 }),
    );
    await expect(getCustomerConnectStatus("v1", "qkit:o1")).resolves.toBe(
      false,
    );
  });

  it("returns null on a non-2xx response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("{}", { status: 500 }),
    );
    await expect(getCustomerConnectStatus("v1", "qkit:o1")).resolves.toBeNull();
  });

  it("returns null on a timeout/network error", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("timeout"));
    await expect(getCustomerConnectStatus("v1", "qkit:o1")).resolves.toBeNull();
  });

  it("returns null on a malformed body", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ connected: "yes" }), { status: 200 }),
    );
    await expect(getCustomerConnectStatus("v1", "qkit:o1")).resolves.toBeNull();
  });
});

describe("notifyCustomer", () => {
  it("posts the right body/headers on success", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true, sent: true }), { status: 200 }),
      );

    await notifyCustomer("v1", "qkit:o1", "Your order is ready for pickup!");

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://merqo.example/api/merqo/notify-customer");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer test-secret",
      "content-type": "application/json",
    });
    expect(JSON.parse(init?.body as string)).toEqual({
      vendor_id: "v1",
      notify_ref: "qkit:o1",
      message: "Your order is ready for pickup!",
    });
  });

  it("passes the optional button through in the body", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true, sent: true }), { status: 200 }),
      );
    const button = { text: "Track order", url: "https://q.example/o" };
    await notifyCustomer("v1", "qkit:o1", "hi", button);
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(init?.body as string)).toEqual({
      vendor_id: "v1",
      notify_ref: "qkit:o1",
      message: "hi",
      button,
    });
  });

  it("never throws on a non-2xx response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "nope" }), { status: 500 }),
    );
    await expect(notifyCustomer("v1", "qkit:o1", "hi")).resolves.toBeNull();
  });

  it("returns sent and delivered when merqo reports both", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, sent: true, delivered: true })),
    );
    await expect(notifyCustomer("v1", "qkit:o1", "hi")).resolves.toEqual({
      sent: true,
      delivered: true,
    });
  });

  it("reads delivered as null when merqo omits it", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, sent: true })),
    );
    await expect(notifyCustomer("v1", "qkit:o1", "hi")).resolves.toEqual({
      sent: true,
      delivered: null,
    });
  });

  it("returns null on an unparseable body", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope"));
    await expect(notifyCustomer("v1", "qkit:o1", "hi")).resolves.toBeNull();
  });

  it("never throws on a network error", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network"));
    await expect(notifyCustomer("v1", "qkit:o1", "hi")).resolves.toBeNull();
  });
});

describe("notifyVendor", () => {
  it("posts the right body/headers on success", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true, sent: true }), { status: 200 }),
      );

    await notifyVendor("vendor-1", "New order #0007 — $7.00");

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://merqo.example/api/merqo/notify-vendor");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer test-secret",
      "content-type": "application/json",
    });
    expect(JSON.parse(init?.body as string)).toEqual({
      vendor_id: "vendor-1",
      message: "New order #0007 — $7.00",
    });
  });

  it.each([
    ["sent", JSON.stringify({ ok: true, sent: true }), "sent"],
    ["not sent", JSON.stringify({ ok: true, sent: false }), "not_connected"],
    ["unreadable", "<html>", "failed"],
  ])("reports a 200 whose body says %s", async (_name, body, sent) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(body, { status: 200 }),
    );
    await expect(notifyVendor("vendor-1", "hi")).resolves.toBe(sent);
  });

  it("never throws on a non-2xx response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "nope" }), { status: 500 }),
    );
    await expect(notifyVendor("vendor-1", "hi")).resolves.toBe("failed");
  });

  it("never throws on a timeout/network error", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network"));
    await expect(notifyVendor("vendor-1", "hi")).resolves.toBe("failed");
  });
});
