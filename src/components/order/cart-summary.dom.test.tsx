// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { CartSummary } from "./cart-summary";

function setup(itemCount: number, total: number) {
  render(
    <CartSummary
      entries={[]}
      itemCount={itemCount}
      total={total}
      priced
      expanded={false}
      onToggle={vi.fn()}
      onDecrement={vi.fn()}
      onIncrement={vi.fn()}
    />,
  );
  return screen.getByRole("button", { expanded: false });
}

describe("CartSummary header", () => {
  it.each([
    [1, 140],
    [12, 12340],
  ])("wraps instead of overflowing at 320px with %i item(s)", (n, total) => {
    const button = setup(n, total);
    expect(button.className).toContain("flex-wrap");
    const right = button.children[1] as HTMLElement;
    expect(right.className).toContain("shrink-0");
    expect(right.className).toContain("ml-auto");
    expect(button.textContent).toContain("Your order");
  });
});
