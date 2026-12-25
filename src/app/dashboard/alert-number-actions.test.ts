import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveAlertNumbers } from "./alert-number-actions";

const mocks = vi.hoisted(() => ({
  entitlement: vi.fn(),
  inFilter: vi.fn(),
  ownFilter: vi.fn(),
  number: vi.fn(),
}));

vi.mock("@/lib/supabase/get-entitlement", () => ({
  loadEntitlement: mocks.entitlement,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    from: () => ({
      select: () => ({
        eq: (column: string, value: string) => {
          mocks.ownFilter(column, value);
          return { in: mocks.inFilter };
        },
      }),
    }),
  }),
}));
vi.mock("@/lib/own-booth-numbering", () => ({
  ownBoothOrderNumber: mocks.number,
}));

const ID = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.entitlement.mockResolvedValue({
    user: { id: "v1" },
    vendor: { id: "v1" },
  });
  mocks.inFilter.mockResolvedValue({
    data: [
      {
        id: ID,
        booth_id: "b1",
        order_number: "0231",
        created_at: "2026-06-12T04:00:00Z",
      },
    ],
    error: null,
  });
  mocks.number.mockResolvedValue("0007");
});

describe("resolveAlertNumbers", () => {
  it("returns the vendor's daily number, reading only their own booths", async () => {
    await expect(resolveAlertNumbers([ID])).resolves.toEqual({ [ID]: "0007" });
    expect(mocks.ownFilter).toHaveBeenCalledWith("booths.vendor_id", "v1");
    expect(mocks.number).toHaveBeenCalledWith("v1", "b1", {
      orderNumber: "0231",
      createdAt: "2026-06-12T04:00:00Z",
    });
  });

  it.each([[[]], [["nope"]], [[ID, ID, ID, ID]]])(
    "rejects %j without reading",
    async (ids) => {
      await expect(resolveAlertNumbers(ids)).resolves.toEqual({});
      expect(mocks.entitlement).not.toHaveBeenCalled();
    },
  );

  it("gives nothing to a signed-out caller", async () => {
    mocks.entitlement.mockResolvedValue({ user: null, vendor: null });
    await expect(resolveAlertNumbers([ID])).resolves.toEqual({});
    expect(mocks.number).not.toHaveBeenCalled();
  });

  it("gives nothing when the order read fails", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    mocks.inFilter.mockResolvedValue({ data: null, error: { message: "x" } });
    await expect(resolveAlertNumbers([ID])).resolves.toEqual({});
  });
});
