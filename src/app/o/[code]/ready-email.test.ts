import { beforeEach, describe, expect, it, vi } from "vitest";

const { insertMock, inMock, orderResult, originMock, insertResult } =
  vi.hoisted(() => ({
    insertMock: vi.fn(),
    inMock: vi.fn(),
    orderResult: { current: { data: { id: "order-1" } } as unknown },
    originMock: vi.fn(),
    insertResult: { current: { error: null } as unknown },
  }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: async () => ({
    from: (table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: (...args: unknown[]) => {
                  inMock(...args);
                  return {
                    maybeSingle: () => Promise.resolve(orderResult.current),
                  };
                },
              }),
            }),
          }),
        };
      }
      return {
        insert: (...args: unknown[]) => {
          insertMock(...args);
          return Promise.resolve(insertResult.current);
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
  insertMock.mockClear();
  orderResult.current = { data: { id: "order-1" } };
  insertResult.current = { error: null };
  originMock.mockResolvedValue("https://qkit.merqo.io");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("storeReadyEmail", () => {
  it("stores the address with the order link when opted in", async () => {
    await storeReadyEmail(
      { customerEmail: " ada@example.com ", emailOptIn: true },
      placed,
    );
    expect(insertMock).toHaveBeenCalledWith({
      order_id: "order-1",
      email: "ada@example.com",
      link_url: "https://qkit.merqo.io/order/b1/0007?t=tok7",
    });
  });

  it("stores nothing when the box is unticked, even with an address typed", async () => {
    await storeReadyEmail(
      { customerEmail: "ada@example.com", emailOptIn: false },
      placed,
    );
    await storeReadyEmail({ customerEmail: "ada@example.com" }, placed);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("stores nothing for an invalid address", async () => {
    await storeReadyEmail(
      { customerEmail: "not-an-email", emailOptIn: true },
      placed,
    );
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("stores the address without a link when the origin is unknown", async () => {
    originMock.mockResolvedValue(null);
    await storeReadyEmail(
      { customerEmail: "ada@example.com", emailOptIn: true },
      placed,
    );
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({ link_url: null }),
    );
  });

  it("does nothing when the order cannot be found", async () => {
    orderResult.current = { data: null };
    await storeReadyEmail(
      { customerEmail: "ada@example.com", emailOptIn: true },
      placed,
    );
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("only looks up an order that is still unfinished", async () => {
    await storeReadyEmail(
      { customerEmail: "ada@example.com", emailOptIn: true },
      placed,
    );
    expect(inMock).toHaveBeenCalledWith("status", [
      "pending",
      "confirmed",
      "preparing",
    ]);
  });

  it("stores nothing for a finished order the lookup excludes", async () => {
    orderResult.current = { data: null };
    await storeReadyEmail(
      { customerEmail: "late@example.com", emailOptIn: true },
      placed,
    );
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("keeps the first address when a replay hits the unique key, without logging", async () => {
    insertResult.current = { error: { code: "23505", message: "dup" } };
    await storeReadyEmail(
      { customerEmail: "ada@example.com", emailOptIn: true },
      placed,
    );
    expect(console.error).not.toHaveBeenCalled();
  });

  it("never throws when the write fails", async () => {
    insertResult.current = { error: { message: "boom" } };
    await expect(
      storeReadyEmail(
        { customerEmail: "ada@example.com", emailOptIn: true },
        placed,
      ),
    ).resolves.toBeUndefined();
  });
});
