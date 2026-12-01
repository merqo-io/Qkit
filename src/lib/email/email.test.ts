import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { rows } = vi.hoisted(() => ({
  rows: {
    claimed: { data: [] as unknown[], error: null as unknown },
    order: { data: null as unknown },
    booth: { data: null as unknown },
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: async () => ({
    from: (table: string) => {
      if (table === "order_ready_emails") {
        return {
          delete: () => ({
            eq: () => ({ select: () => Promise.resolve(rows.claimed) }),
          }),
        };
      }
      const result = table === "orders" ? rows.order : rows.booth;
      return {
        select: () => ({
          eq: () => ({ maybeSingle: () => Promise.resolve(result) }),
        }),
      };
    },
  }),
}));
vi.mock("@/lib/order-display", () => ({
  resolveOrderDisplay: async (
    _s: unknown,
    _b: string,
    _v: string,
    o: { orderNumber: string },
  ) => o.orderNumber,
}));

import {
  buildOrderReadyEmail,
  escapeHtml,
  sendOrderReadyEmail,
} from "./order-ready";
import { sendEmail } from "./resend";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("RESEND_FROM", "Merqo <noreply@mail.merqo.io>");
  rows.claimed = {
    data: [{ email: "ada@example.com", link_url: "https://x.merqo.io/o" }],
    error: null,
  };
  rows.order = {
    data: { booth_id: "b1", order_number: "0007", created_at: "2026-12-01" },
  };
  rows.booth = { data: { name: "Kopi Cart", vendor_id: "v1" } };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("buildOrderReadyEmail", () => {
  it("names the booth and order and links the order page", () => {
    const mail = buildOrderReadyEmail({
      boothName: "Kopi Cart",
      orderNumber: "0007",
      link: "https://x.merqo.io/o",
    });
    expect(mail.subject).toBe("Order #0007 is ready");
    expect(mail.text).toContain("please collect");
    expect(mail.text).toContain("Kopi Cart");
    expect(mail.text).toContain("https://x.merqo.io/o");
    expect(mail.html).toContain('href="https://x.merqo.io/o"');
  });

  it("omits the link when there is none", () => {
    const mail = buildOrderReadyEmail({
      boothName: "Kopi Cart",
      orderNumber: "0007",
      link: null,
    });
    expect(mail.text).not.toContain("View your order");
    expect(mail.html).not.toContain("<a ");
  });

  it("escapes the vendor-controlled booth name in the HTML", () => {
    const mail = buildOrderReadyEmail({
      boothName: '<script>alert("x")</script>',
      orderNumber: "1",
      link: null,
    });
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
    expect(escapeHtml(`a&b'"`)).toBe("a&amp;b&#39;&quot;");
  });
});

describe("sendEmail", () => {
  const message = { to: "a@b.co", subject: "s", text: "t", html: "<p>t</p>" };

  it("posts to Resend with the key and sender", async () => {
    expect(await sendEmail(message)).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.Authorization).toBe("Bearer re_test");
    expect(JSON.parse(init.body)).toMatchObject({
      from: "Merqo <noreply@mail.merqo.io>",
      to: ["a@b.co"],
      subject: "s",
    });
  });

  it("does not call fetch when the env is unset", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    expect(await sendEmail(message)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns false on a rejected or thrown request without throwing", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 422 });
    expect(await sendEmail(message)).toBe(false);
    fetchMock.mockRejectedValueOnce(new Error("network"));
    expect(await sendEmail(message)).toBe(false);
  });
});

describe("sendOrderReadyEmail", () => {
  it("sends one email to the claimed address", async () => {
    await sendOrderReadyEmail("order-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.to).toEqual(["ada@example.com"]);
    expect(body.subject).toBe("Order #0007 is ready");
  });

  it("sends nothing when no address was stored or it was already claimed", async () => {
    rows.claimed = { data: [], error: null };
    await sendOrderReadyEmail("order-1");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends nothing and claims nothing when the env is unset", async () => {
    vi.stubEnv("RESEND_FROM", "");
    await sendOrderReadyEmail("order-1");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never throws when Resend fails", async () => {
    fetchMock.mockRejectedValue(new Error("down"));
    await expect(sendOrderReadyEmail("order-1")).resolves.toBeUndefined();
  });

  it("never throws when the claim fails", async () => {
    rows.claimed = { data: [], error: { message: "boom" } };
    await expect(sendOrderReadyEmail("order-1")).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
