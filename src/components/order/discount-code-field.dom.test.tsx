// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { useState } from "react";
import { render, screen } from "@testing-library/react";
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

  it("shows a re-check error handed down by the parent", () => {
    render(
      <DiscountCodeField
        boothCode="B1"
        subtotalCents={120}
        lines={[teh]}
        applied={null}
        disabled={false}
        onChange={() => {}}
        recheckError="This code needs Kopi in your order."
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("needs Kopi");
  });

  it("does not re-check on its own when the cart differs", () => {
    render(<Harness lines={[teh]} subtotalCents={120} initial={freeKopi} />);
    expect(checkDiscountCode).not.toHaveBeenCalled();
  });
});
