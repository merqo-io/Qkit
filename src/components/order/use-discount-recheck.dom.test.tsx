// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { useDiscountRecheck } from "./use-discount-recheck";
import type { AppliedDiscount } from "./discount-code-field";

const { checkDiscountCode } = vi.hoisted(() => ({
  checkDiscountCode: vi.fn(),
}));

vi.mock("@/app/o/[code]/actions", () => ({ checkDiscountCode }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

type Line = { menuItemId: string; quantity: number };

const kopi: Line = { menuItemId: "kopi", quantity: 1 };
const teh: Line = { menuItemId: "teh", quantity: 1 };

const keyOf = (subtotal: number, lines: Line[]) =>
  `${subtotal}|${JSON.stringify(lines.map((l) => ({ ...l, options: [] })))}`;

const freeKopi: AppliedDiscount = {
  code: "ZZFREE1",
  discountCents: 140,
  label: "Free: Kopi",
  cartKey: keyOf(260, [kopi, teh]),
};

const tenPercent: AppliedDiscount = {
  code: "TEN",
  discountCents: 100,
  label: null,
  cartKey: keyOf(1000, [kopi]),
};

function setup(lines: Line[], subtotal: number) {
  return renderHook(
    (props: { lines: Line[]; subtotal: number }) =>
      useDiscountRecheck("B1", props.subtotal, props.lines),
    { initialProps: { lines, subtotal } },
  );
}

describe("useDiscountRecheck", () => {
  beforeEach(() => {
    checkDiscountCode.mockReset();
    vi.mocked(toast.error).mockReset();
  });

  it("clears the code and keeps the error when the free item leaves the cart", async () => {
    checkDiscountCode.mockResolvedValue({
      success: false,
      error: "This code needs Kopi in your order.",
    });
    const { result, rerender } = setup([kopi, teh], 260);
    act(() => result.current.setDiscount(freeKopi));
    expect(checkDiscountCode).not.toHaveBeenCalled();
    rerender({ lines: [teh], subtotal: 120 });
    await waitFor(() => expect(result.current.discount).toBeNull());
    expect(result.current.discountError).toContain("needs Kopi");
    expect(toast.error).toHaveBeenCalledWith(
      "This code needs Kopi in your order.",
    );
  });

  it("updates a percent amount without any sheet mounted", async () => {
    checkDiscountCode.mockResolvedValue({
      success: true,
      code: "TEN",
      discountCents: 50,
      label: null,
    });
    const { result, rerender } = setup([kopi], 1000);
    act(() => result.current.setDiscount(tenPercent));
    rerender({ lines: [kopi], subtotal: 500 });
    await waitFor(() =>
      expect(result.current.discount?.discountCents).toBe(50),
    );
    expect(result.current.discountError).toBeNull();
  });

  it("re-checks once per cart change", async () => {
    checkDiscountCode.mockResolvedValue({
      success: true,
      code: "TEN",
      discountCents: 50,
      label: null,
    });
    const { result, rerender } = setup([kopi], 1000);
    act(() => result.current.setDiscount(tenPercent));
    rerender({ lines: [kopi], subtotal: 500 });
    await waitFor(() =>
      expect(result.current.discount?.discountCents).toBe(50),
    );
    rerender({ lines: [kopi], subtotal: 500 });
    expect(checkDiscountCode).toHaveBeenCalledTimes(1);
  });

  it("dismisses the kept error", async () => {
    checkDiscountCode.mockResolvedValue({ success: false, error: "No." });
    const { result, rerender } = setup([kopi, teh], 260);
    act(() => result.current.setDiscount(freeKopi));
    rerender({ lines: [teh], subtotal: 120 });
    await waitFor(() => expect(result.current.discountError).toBe("No."));
    act(() => result.current.dismissDiscountError());
    expect(result.current.discountError).toBeNull();
  });
});
