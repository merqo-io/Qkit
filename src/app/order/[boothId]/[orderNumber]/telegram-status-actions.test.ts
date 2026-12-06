import { beforeEach, describe, expect, it, vi } from "vitest";
import { readTelegramConnected } from "./telegram-status-actions";

const { fromMock, rateLimitMock, statusMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
  rateLimitMock: vi.fn(),
  statusMock: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ "x-forwarded-for": "1.2.3.4" })),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => Promise.resolve({ from: fromMock }),
}));
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: (...args: unknown[]) => rateLimitMock(...args),
  clientIp: () => "1.2.3.4",
}));
vi.mock("@/lib/merqo/customer-notify", () => ({
  getCustomerConnectStatus: (...args: unknown[]) => statusMock(...args),
}));

const BOOTH = "22222222-2222-4222-8222-222222222222";
const TOKEN = "33333333-3333-4333-8333-333333333333";
const ORDER_ID = "44444444-4444-4444-8444-444444444444";

function chain(data: unknown) {
  const obj: Record<string, unknown> = {};
  obj.select = () => obj;
  obj.eq = () => obj;
  obj.maybeSingle = () => Promise.resolve({ data });
  return obj;
}

function setup(order: unknown, booth: unknown = { vendor_id: "v1" }) {
  fromMock.mockImplementation((table: string) =>
    chain(table === "orders" ? order : booth),
  );
}

beforeEach(() => {
  fromMock.mockReset();
  statusMock.mockReset().mockResolvedValue(true);
  rateLimitMock.mockReset().mockResolvedValue(true);
});

describe("readTelegramConnected", () => {
  it("returns merqo's status for a waiting order", async () => {
    setup({ id: ORDER_ID, status: "preparing" });
    await expect(readTelegramConnected(BOOTH, "12", TOKEN)).resolves.toBe(true);
    expect(statusMock).toHaveBeenCalledWith("v1", `qkit:${ORDER_ID}`);
  });

  it("applies both the per-token and per-IP rate limits", async () => {
    setup({ id: ORDER_ID, status: "preparing" });
    await readTelegramConnected(BOOTH, "12", TOKEN);
    expect(rateLimitMock).toHaveBeenCalledWith(`tg-status:${TOKEN}`, 30, 60);
    expect(rateLimitMock).toHaveBeenCalledWith("tg-status-ip:1.2.3.4", 60, 60);
  });

  it("returns null when the IP bucket is exhausted", async () => {
    rateLimitMock.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    setup({ id: ORDER_ID, status: "preparing" });
    await expect(readTelegramConnected(BOOTH, "12", TOKEN)).resolves.toBeNull();
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("returns null for an invalid ref without touching anything", async () => {
    await expect(readTelegramConnected("bad", "12", TOKEN)).resolves.toBeNull();
    expect(rateLimitMock).not.toHaveBeenCalled();
  });

  it("does not query the booth when the order token does not match", async () => {
    setup(null);
    await expect(readTelegramConnected(BOOTH, "12", TOKEN)).resolves.toBeNull();
    expect(fromMock).toHaveBeenCalledTimes(1);
    expect(fromMock).toHaveBeenCalledWith("orders");
  });

  it.each(["ready", "completed", "cancelled"])(
    "returns null once the order is %s",
    async (status) => {
      setup({ id: ORDER_ID, status });
      await expect(
        readTelegramConnected(BOOTH, "12", TOKEN),
      ).resolves.toBeNull();
      expect(statusMock).not.toHaveBeenCalled();
    },
  );
});
