import { describe, expect, it, vi, beforeEach } from "vitest";
import { setItemAvailability } from "./item-availability-actions";

const { fromMock, getUserMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
  getUserMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () => Promise.resolve({ from: fromMock }),
}));
vi.mock("@/lib/supabase/get-user", () => ({ getUser: getUserMock }));

const BOOTH = "00000000-0000-4000-8000-000000000001";

function select(data: unknown) {
  return {
    select: () => ({
      eq: () => ({ maybeSingle: () => Promise.resolve({ data }) }),
    }),
  };
}

function update(result: { data: unknown; error: unknown }) {
  const payload = vi.fn();
  const chain = {
    update: (value: unknown) => {
      payload(value);
      return {
        eq: () => ({
          eq: () => ({
            select: () => ({ maybeSingle: () => Promise.resolve(result) }),
          }),
        }),
      };
    },
  };
  return { chain, payload };
}

const booth = {
  menu_items: [
    { id: "a", name: "Teh", available: true, cost_cents: 50 },
    { id: "b", name: "Kopi", available: true },
  ],
  menu_revision: 3,
};

beforeEach(() => {
  fromMock.mockReset();
  getUserMock.mockReset().mockResolvedValue({ id: "u1" });
});

describe("setItemAvailability", () => {
  it("rejects bad input without touching the database", async () => {
    const res = await setItemAvailability("nope", "a", false);
    expect(res.success).toBe(false);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("requires a signed-in user", async () => {
    getUserMock.mockResolvedValue(null);
    const res = await setItemAvailability(BOOTH, "a", false);
    expect(res).toEqual({ success: false, error: "Not authenticated" });
  });

  it("fails for a booth RLS hides", async () => {
    fromMock.mockReturnValueOnce(select(null));
    const res = await setItemAvailability(BOOTH, "a", false);
    expect(res).toEqual({ success: false, error: "Booth not found" });
  });

  it("fails for an unknown item", async () => {
    fromMock.mockReturnValueOnce(select(booth));
    const res = await setItemAvailability(BOOTH, "zzz", false);
    expect(res).toEqual({ success: false, error: "Item not found" });
  });

  it("flips only the one item and bumps the revision", async () => {
    const { chain, payload } = update({ data: { id: BOOTH }, error: null });
    fromMock.mockReturnValueOnce(select(booth)).mockReturnValueOnce(chain);
    const res = await setItemAvailability(BOOTH, "a", false);
    expect(res.success).toBe(true);
    expect(payload).toHaveBeenCalledWith({
      menu_items: [
        { id: "a", name: "Teh", available: false, cost_cents: 50 },
        { id: "b", name: "Kopi", available: true },
      ],
      menu_revision: 4,
    });
  });

  it("reports a concurrent menu edit", async () => {
    const { chain } = update({ data: null, error: null });
    fromMock.mockReturnValueOnce(select(booth)).mockReturnValueOnce(chain);
    const res = await setItemAvailability(BOOTH, "a", false);
    expect(res).toEqual({
      success: false,
      error: "The menu changed. Try again.",
    });
  });

  it("reports a write error", async () => {
    const { chain } = update({ data: null, error: { message: "x" } });
    fromMock.mockReturnValueOnce(select(booth)).mockReturnValueOnce(chain);
    const res = await setItemAvailability(BOOTH, "a", true);
    expect(res).toEqual({
      success: false,
      error: "Could not update the item",
    });
  });
});
