import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordNotifyFailure } from "./ops-notify-failures";

const { afterMock, rateLimitMock, insertMock, fromMock } = vi.hoisted(() => ({
  afterMock: vi.fn(),
  rateLimitMock: vi.fn(),
  insertMock: vi.fn(),
  fromMock: vi.fn(),
}));

vi.mock("next/server", () => ({ after: afterMock }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: rateLimitMock }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => Promise.resolve({ from: fromMock }),
}));

const ROWS: Record<string, unknown> = {
  orders: { booth_id: "booth-1" },
  booths: { vendor_id: "vendor-1" },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  // Outside a request, like a script: after() throws.
  afterMock.mockImplementation(() => {
    throw new Error("outside a request scope");
  });
  rateLimitMock.mockResolvedValue(true);
  insertMock.mockResolvedValue({ error: null });
  fromMock.mockImplementation((table: string) => ({
    select: () => ({
      eq: () => ({
        maybeSingle: () => Promise.resolve({ data: ROWS[table] }),
      }),
    }),
    insert: insertMock,
  }));
});

describe("recordNotifyFailure", () => {
  it("writes one action_error row with ids and the channel only", async () => {
    await recordNotifyFailure("push", { orderId: "order-1" });
    expect(insertMock).toHaveBeenCalledExactlyOnceWith({
      vendor_id: "vendor-1",
      kind: "action_error",
      ref: "order-1",
      code: "notify_push",
    });
    expect(rateLimitMock).toHaveBeenCalledWith(
      "notify_fail:push:booth-1",
      1,
      3600,
    );
  });

  it("refers to the booth when there is no order id", async () => {
    await recordNotifyFailure("print", { boothId: "booth-1" });
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({ ref: "booth-1", code: "notify_print" }),
    );
  });

  it("writes nothing for a second failure in the hour", async () => {
    rateLimitMock.mockResolvedValueOnce(true).mockResolvedValue(false);
    await recordNotifyFailure("print", { boothId: "booth-1" });
    await recordNotifyFailure("print", { boothId: "booth-1" });
    expect(insertMock).toHaveBeenCalledTimes(1);
  });

  it("writes after the response when there is one", async () => {
    let task: (() => Promise<void>) | undefined;
    afterMock.mockImplementation((t: () => Promise<void>) => {
      task = t;
    });
    await recordNotifyFailure("push", { orderId: "order-1" });
    expect(insertMock).not.toHaveBeenCalled();
    await task?.();
    expect(insertMock).toHaveBeenCalledTimes(1);
  });

  it("never throws when the insert or the lookup fails", async () => {
    insertMock.mockRejectedValue(new Error("db down"));
    await expect(
      recordNotifyFailure("push", { orderId: "order-1" }),
    ).resolves.toBeUndefined();
    fromMock.mockImplementation(() => {
      throw new Error("db down");
    });
    await expect(
      recordNotifyFailure("push", { orderId: "order-1" }),
    ).resolves.toBeUndefined();
  });
});
