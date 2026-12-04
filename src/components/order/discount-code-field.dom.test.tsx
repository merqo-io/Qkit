// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { DiscountCodeField, type AppliedDiscount } from "./discount-code-field";

const { checkDiscountCode } = vi.hoisted(() => ({
  checkDiscountCode: vi.fn(),
}));

vi.mock("@/app/o/[code]/actions", () => ({ checkDiscountCode }));

type Line = { menuItemId: string; quantity: number };

const kopi: Line = { menuItemId: "kopi", quantity: 1 };
const teh: Line = { menuItemId: "teh", quantity: 1 };

function Harness({
  lines,
  subtotalCents,
  initial,
}: {
  lines: Line[];
  subtotalCents: number;
  initial: AppliedDiscount | null;
}) {
  const [applied, setApplied] = useState<AppliedDiscount | null>(initial);
  return (
    <DiscountCodeField
      boothCode="B1"
      subtotalCents={subtotalCents}
      lines={lines}
      applied={applied}
      disabled={false}
      onChange={setApplied}
    />
  );
}

const cartKey = (subtotal: number, lines: Line[]) =>
  `${subtotal}|${JSON.stringify(lines.map((l) => ({ ...l, options: [] })))}`;

const freeKopi: AppliedDiscount = {
  code: "ZZFREE1",
  discountCents: 140,
  label: "Free: Kopi",
  cartKey: cartKey(260, [kopi, teh]),
};

describe("DiscountCodeField", () => {
  beforeEach(() => checkDiscountCode.mockReset());

  it("drops a free item code when its item leaves the cart", async () => {
    checkDiscountCode.mockResolvedValue({
      success: false,
      error: "This code needs Kopi in your order.",
    });
    const { rerender } = render(
      <Harness lines={[kopi, teh]} subtotalCents={260} initial={freeKopi} />,
    );
    expect(checkDiscountCode).not.toHaveBeenCalled();
    rerender(<Harness lines={[teh]} subtotalCents={120} initial={freeKopi} />);
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("needs Kopi"),
    );
    expect(screen.queryByText("applied")).toBeNull();
  });

  it("re-checks on remount when the cart changed while unmounted", async () => {
    checkDiscountCode.mockResolvedValue({
      success: false,
      error: "This code needs Kopi in your order.",
    });
    render(<Harness lines={[teh]} subtotalCents={120} initial={freeKopi} />);
    await waitFor(() =>
      expect(checkDiscountCode).toHaveBeenCalledWith("B1", "ZZFREE1", 120, [
        { menuItemId: "teh", quantity: 1, options: [] },
      ]),
    );
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  });

  it("updates the amount when the subtotal changes", async () => {
    checkDiscountCode.mockResolvedValue({
      success: true,
      code: "TEN",
      discountCents: 50,
      label: null,
    });
    const tenPct: AppliedDiscount = {
      code: "TEN",
      discountCents: 100,
      label: null,
      cartKey: cartKey(1000, [kopi]),
    };
    render(<Harness lines={[kopi]} subtotalCents={500} initial={tenPct} />);
    await waitFor(() => expect(screen.getByText(/0\.50/)).toBeTruthy());
    expect(checkDiscountCode).toHaveBeenCalledTimes(1);
  });

  it("does not re-check when the cart matches what was validated", () => {
    render(
      <Harness lines={[kopi, teh]} subtotalCents={260} initial={freeKopi} />,
    );
    expect(checkDiscountCode).not.toHaveBeenCalled();
  });
});
