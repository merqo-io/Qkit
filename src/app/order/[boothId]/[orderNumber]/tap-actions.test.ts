import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordReadyTap } from "./tap-actions";

const { orderRow, notifRow, updateMock, updateEqs } = vi.hoisted(() => ({
  orderRow: vi.fn(),
  notifRow: vi.fn(),
  updateMock: vi.fn(),
  updateEqs: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: async () => ({
    from: (table: string) => {
      if (table === "orders") {
        const q = { eq: () => q, maybeSingle: orderRow };
        return { select: () => q };
      }
      return {
        select: () => {
          const q = { eq: () => q, maybeSingle: notifRow };
          return q;
        },
        update: (patch: unknown) => {
          updateMock(patch);
          const q = {
            eq: (col: string, val: unknown) => {
              updateEqs(col, val);
              return updateEqs.mock.calls.length % 2 === 0
                ? Promise.resolve({ error: null })
                : q;
            },
          };
          return q;
        },
      };
    },
  }),
}));

const BOOTH = "00000000-0000-4000-8000-0000000000b1";
const TOKEN = "00000000-0000-4000-8000-0000000000a1";

beforeEach(() => {
  orderRow.mockReset().mockResolvedValue({ data: { id: "o1" } });
  notifRow
    .mockReset()
    .mockResolvedValue({ data: { tap_count: 0, first_tapped_at: null } });
  updateMock.mockReset();
  updateEqs.mockReset();
});

describe("recordReadyTap", () => {
  it("increments the count and stamps the first tap", async () => {
    const res = await recordReadyTap(BOOTH, "12", TOKEN);
    expect(res.success).toBe(true);
    expect(updateMock).toHaveBeenCalledWith({
      tap_count: 1,
      first_tapped_at: expect.any(String),
    });
    expect(updateEqs).toHaveBeenCalledWith("tap_count", 0);
  });

  it("keeps the original first_tapped_at on a later tap", async () => {
    notifRow.mockResolvedValue({
      data: { tap_count: 2, first_tapped_at: "2026-12-01T00:00:00.000Z" },
    });
    await recordReadyTap(BOOTH, "12", TOKEN);
    expect(updateMock).toHaveBeenCalledWith({
      tap_count: 3,
      first_tapped_at: "2026-12-01T00:00:00.000Z",
    });
  });

  it("rejects a malformed token without touching the database", async () => {
    const res = await recordReadyTap(BOOTH, "12", "nope");
    expect(res.success).toBe(false);
    expect(orderRow).not.toHaveBeenCalled();
  });

  it("rejects a token that matches no order", async () => {
    orderRow.mockResolvedValue({ data: null });
    const res = await recordReadyTap(BOOTH, "12", TOKEN);
    expect(res.success).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("is a no-op when no notification row exists", async () => {
    notifRow.mockResolvedValue({ data: null });
    const res = await recordReadyTap(BOOTH, "12", TOKEN);
    expect(res.success).toBe(true);
    expect(updateMock).not.toHaveBeenCalled();
  });
});
