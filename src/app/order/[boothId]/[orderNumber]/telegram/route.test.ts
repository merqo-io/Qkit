import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const { fromMock, rateLimitMock, mintMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
  rateLimitMock: vi.fn(),
  mintMock: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ "x-forwarded-for": "1.2.3.4" })),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => Promise.resolve({ from: fromMock }),
}));
vi.mock("@/lib/rate-limit", () => ({
  rateLimitStrict: (...args: unknown[]) => rateLimitMock(...args),
  clientIp: () => "1.2.3.4",
}));
vi.mock("@/lib/merqo/customer-notify", () => ({
  mintCustomerConnectToken: (...args: unknown[]) => mintMock(...args),
}));

const BOOTH = "22222222-2222-4222-8222-222222222222";
const TOKEN = "33333333-3333-4333-8333-333333333333";
const ORDER_ID = "44444444-4444-4444-8444-444444444444";
const DEEP_LINK = "https://t.me/merqobot?start=abc";
const STATUS_PAGE = `http://localhost/order/${BOOTH}/12?t=${TOKEN}`;

const eqMock = vi.fn();

function chain(data: unknown) {
  const obj: Record<string, unknown> = {};
  obj.select = () => obj;
  obj.eq = (...args: unknown[]) => {
    eqMock(...args);
    return obj;
  };
  obj.maybeSingle = () => Promise.resolve({ data });
  return obj;
}

function setup(order: unknown, booth: unknown = { vendor_id: "v1" }) {
  fromMock.mockImplementation((table: string) =>
    chain(table === "orders" ? order : booth),
  );
}

function call(token: string = TOKEN, orderNumber = "12") {
  return GET(
    new Request(
      `http://localhost/order/${BOOTH}/${orderNumber}/telegram?t=${token}`,
    ),
    { params: Promise.resolve({ boothId: BOOTH, orderNumber }) },
  );
}

beforeEach(() => {
  fromMock.mockReset();
  eqMock.mockReset();
  rateLimitMock.mockReset().mockResolvedValue(true);
  mintMock
    .mockReset()
    .mockResolvedValue({ token: "abc", deep_link: DEEP_LINK });
});

describe("telegram connect route", () => {
  it.each(["pending", "confirmed", "preparing"])(
    "mints a fresh token and redirects to the deep link for a %s order",
    async (status) => {
      setup({ id: ORDER_ID, status });
      const res = await call();
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe(DEEP_LINK);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(mintMock).toHaveBeenCalledWith("v1", "QKit", `qkit:${ORDER_ID}`);
    },
  );

  it.each(["ready", "completed", "cancelled"])(
    "returns to the status page for a %s order without minting",
    async (status) => {
      setup({ id: ORDER_ID, status });
      const res = await call();
      expect(res.headers.get("location")).toBe(STATUS_PAGE);
      expect(mintMock).not.toHaveBeenCalled();
    },
  );

  it("sends a malformed token home without touching the database", async () => {
    const res = await call("nope");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("http://localhost/");
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("returns to the status page when rate limited", async () => {
    rateLimitMock.mockResolvedValue(false);
    const res = await call();
    expect(res.headers.get("location")).toBe(STATUS_PAGE);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("returns to the status page when the order is not found", async () => {
    setup(null);
    const res = await call();
    expect(res.headers.get("location")).toBe(STATUS_PAGE);
    expect(mintMock).not.toHaveBeenCalled();
  });

  it("returns to the status page when the mint fails", async () => {
    setup({ id: ORDER_ID, status: "pending" });
    mintMock.mockResolvedValue(null);
    const res = await call();
    expect(res.headers.get("location")).toBe(STATUS_PAGE);
  });

  it.each([
    "https://evil.example/?start=abc",
    "javascript:alert(1)",
    "http://t.me/merqobot?start=abc",
    "https://t.me.evil.example/x",
  ])("refuses a non-Telegram deep link: %s", async (deep_link) => {
    setup({ id: ORDER_ID, status: "pending" });
    mintMock.mockResolvedValue({ token: "abc", deep_link });
    const res = await call();
    expect(res.headers.get("location")).toBe(STATUS_PAGE);
  });

  it("returns to the status page when the IP bucket denies but the token bucket allows", async () => {
    rateLimitMock.mockImplementation((key: string) =>
      Promise.resolve(!key.startsWith("tg-connect-ip:")),
    );
    const res = await call();
    expect(res.headers.get("location")).toBe(STATUS_PAGE);
    expect(rateLimitMock).toHaveBeenCalledWith("tg-connect-ip:1.2.3.4", 60, 60);
    expect(fromMock).not.toHaveBeenCalled();
    expect(mintMock).not.toHaveBeenCalled();
  });

  it("matches the order on the request access token", async () => {
    setup(null);
    await call();
    expect(eqMock).toHaveBeenCalledWith("access_token", TOKEN);
    expect(mintMock).not.toHaveBeenCalled();
  });

  it.each([null, { vendor_id: null }])(
    "returns to the status page when the booth is missing or has no vendor: %j",
    async (booth) => {
      setup({ id: ORDER_ID, status: "pending" }, booth);
      const res = await call();
      expect(res.headers.get("location")).toBe(STATUS_PAGE);
      expect(mintMock).not.toHaveBeenCalled();
    },
  );
});
