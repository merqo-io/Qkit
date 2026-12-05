import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildOrderReceiptEmail,
  escapeHtml,
  paymentLine,
  type ReceiptInput,
} from "./order-receipt";
import { sendEmail } from "./resend";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("RESEND_FROM", "merqo <noreply@mail.merqo.io>");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const base: ReceiptInput = {
  boothId: undefined,
} as unknown as ReceiptInput;

function receipt(overrides: Partial<ReceiptInput> = {}): ReceiptInput {
  return {
    ...base,
    boothName: "Kopi Cart",
    orderNumber: "0007",
    placedAt: "2026-12-01T16:30:00Z",
    customerName: "Ada",
    lines: [
      { name: "Kopi O", quantity: 2, options: "Less ice", amountCents: 360 },
      { name: "Toast", quantity: 1, options: "", amountCents: 250 },
    ],
    priced: true,
    discountLabel: null,
    discountCents: 0,
    totalCents: 610,
    paymentStatus: "not_required",
    paymentMethodKind: null,
    paidAt: null,
    link: "https://x.merqo.io/o",
    ...overrides,
  };
}

describe("buildOrderReceiptEmail", () => {
  it("keeps the subject on one line when the booth name has line breaks", () => {
    const mail = buildOrderReceiptEmail(
      receipt({ boothName: "Kopi\r\nBcc: x@evil.co\u0000  Cart" }),
    );
    expect(mail.subject).toBe(
      "Your receipt from Kopi Bcc: x@evil.co Cart (order #0007)",
    );
  });

  it("lists booth, order, lines, options, total and the order link", () => {
    const mail = buildOrderReceiptEmail(receipt());
    expect(mail.subject).toBe("Your receipt from Kopi Cart (order #0007)");
    expect(mail.text).toContain("Order receipt");
    expect(mail.text).toContain("Order #0007");
    expect(mail.text).toContain("Ada");
    expect(mail.text).toContain("2 x Kopi O $3.60");
    expect(mail.text).toContain("Less ice");
    expect(mail.text).toContain("Total $6.10");
    expect(mail.text).toContain("View your order: https://x.merqo.io/o");
    expect(mail.text).toContain("not a tax invoice");
    expect(mail.html).toContain('href="https://x.merqo.io/o"');
    expect(mail.html).toContain("max-width:480px");
  });

  it("renders the date and time in Singapore time", () => {
    const mail = buildOrderReceiptEmail(receipt());
    expect(mail.text).toMatch(/2 Dec 2026/);
    expect(mail.text).toMatch(/12:30\s?am/i);
  });

  it("shows a discount line with its label", () => {
    const mail = buildOrderReceiptEmail(
      receipt({
        discountLabel: "Free: Toast",
        discountCents: 250,
        totalCents: 360,
      }),
    );
    expect(mail.text).toContain("Free: Toast -$2.50");
    expect(mail.text).toContain("Total $3.60");
    expect(mail.html).toContain("Free: Toast");
  });

  it("omits amounts, discount and total for an unpriced order", () => {
    const mail = buildOrderReceiptEmail(
      receipt({
        priced: false,
        discountCents: 100,
        lines: [
          { name: "Kopi O", quantity: 1, options: "", amountCents: null },
        ],
      }),
    );
    expect(mail.text).toContain("1 x Kopi O");
    expect(mail.text).not.toContain("$");
    expect(mail.text).not.toContain("Total");
  });

  it("falls back without an order number and without a link", () => {
    const mail = buildOrderReceiptEmail(
      receipt({ orderNumber: null, link: null }),
    );
    expect(mail.subject).toBe("Your receipt from Kopi Cart");
    expect(mail.text).not.toContain("Order #");
    expect(mail.text).not.toContain("View your order");
    expect(mail.html).not.toContain("<a ");
  });

  it("escapes vendor and customer strings in the HTML", () => {
    const mail = buildOrderReceiptEmail(
      receipt({
        boothName: '<script>alert("x")</script>',
        customerName: "<b>Ada</b>",
        lines: [
          { name: "<i>x</i>", quantity: 1, options: "<u>", amountCents: 1 },
        ],
        discountLabel: "<s>",
        discountCents: 1,
      }),
    );
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).not.toContain("<b>");
    expect(mail.html).not.toContain("<i>");
    expect(mail.html).not.toContain("<u>");
    expect(mail.html).toContain("&lt;script&gt;");
    expect(escapeHtml(`a&b'"`)).toBe("a&amp;b&#39;&quot;");
  });
});

describe("paymentLine", () => {
  it("covers every payment state", () => {
    expect(paymentLine("not_required", null, null)).toBe("Pay at the stall");
    expect(paymentLine("pending", "paynow", null)).toBe("Not paid yet");
    expect(paymentLine("claimed", "paynow", null)).toBe(
      "Payment sent, waiting for the stall to confirm",
    );
    expect(paymentLine("confirmed", "paynow", null)).toBe("Paid by PayNow");
    expect(paymentLine("confirmed", "pointer", null)).toBe("Paid");
    expect(paymentLine("confirmed", "paynow", "2026-12-01T16:30:00Z")).toMatch(
      /^Paid by PayNow at 12:30\s?am$/i,
    );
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
      from: "merqo <noreply@mail.merqo.io>",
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
