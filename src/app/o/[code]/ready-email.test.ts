import { beforeEach, describe, expect, it, vi } from "vitest";

const { upsertMock, orderResult, originMock, upsertResult } = vi.hoisted(
  () => ({
    upsertMock: vi.fn(),
    orderResult: { current: { data: { id: "order-1" } } as unknown },
    originMock: vi.fn(),
    upsertResult: { current: { error: null } as unknown },
  }),
);

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: async () => ({
    from: (table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => Promise.resolve(orderResult.current),
              }),
            }),
          }),
        };
      }
      return {
        upsert: (...args: unknown[]) => {
          upsertMock(...args);
          return Promise.resolve(upsertResult.current);
        },
      };
    },
  }),
}));
vi.mock("@/lib/request-origin", () => ({
  requestOrigin: () => originMock(),
}));

import { storeReadyEmail } from "./ready-email";

const placed = { boothId: "b1", orderNumber: "0007", accessToken: "tok7" };

beforeEach(() => {
  upsertMock.mockClear();
  orderResult.current = { data: { id: "order-1" } };
  upsertResult.current = { error: null };
  originMock.mockResolvedValue("https://qkit.merqo.io");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("storeReadyEmail", () => {
  it("stores the address with the order link when opted in", async () => {
    await storeReadyEmail(
      { customerEmail: " ada@example.com ", emailOptIn: true },
      placed,
    );
    expect(upsertMock).toHaveBeenCalledWith(
      {
        order_id: "order-1",
        email: "ada@example.com",
        link_url: "https://qkit.merqo.io/order/b1/0007?t=tok7",
      },
      { onConflict: "order_id" },
    );
  });

  it("stores nothing when the box is unticked, even with an address typed", async () => {
    await storeReadyEmail(
      { customerEmail: "ada@example.com", emailOptIn: false },
      placed,
    );
    await storeReadyEmail({ customerEmail: "ada@example.com" }, placed);
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it("stores nothing for an invalid address", async () => {
    await storeReadyEmail(
      { customerEmail: "not-an-email", emailOptIn: true },
      placed,
    );
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it("stores the address without a link when the origin is unknown", async () => {
    originMock.mockResolvedValue(null);
    await storeReadyEmail(
      { customerEmail: "ada@example.com", emailOptIn: true },
      placed,
    );
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ link_url: null }),
      expect.anything(),
    );
  });

  it("does nothing when the order cannot be found", async () => {
    orderResult.current = { data: null };
    await storeReadyEmail(
      { customerEmail: "ada@example.com", emailOptIn: true },
      placed,
    );
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it("never throws when the write fails", async () => {
    upsertResult.current = { error: { message: "boom" } };
    await expect(
      storeReadyEmail(
        { customerEmail: "ada@example.com", emailOptIn: true },
        placed,
      ),
    ).resolves.toBeUndefined();
  });
});
