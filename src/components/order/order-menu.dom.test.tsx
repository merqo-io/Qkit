// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { OrderMenu } from "@/components/order/order-menu";

const sections = ["coffee", "tea", "toast"].map((id) => ({
  id,
  label: id,
  items: [{ id, name: id, description: "", available: true }],
}));
const tops: Record<string, number> = {};
const current = () =>
  document.querySelector('[aria-current="true"]')?.textContent;

function scrollToTea() {
  Object.assign(tops, { "section-coffee": -500, "section-tea": 10 });
  act(() => void fireEvent.scroll(document));
  act(() => void vi.advanceTimersByTime(20));
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(tops, { "section-coffee": 0, "section-tea": 500 });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      return { top: tops[this.id] ?? 1000, bottom: 0 } as DOMRect;
    },
  );
  render(
    <OrderMenu
      sections={sections}
      menuItems={[]}
      renderItemCard={() => null}
    />,
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("menu section tabs", () => {
  it.each([
    ["the scroll settles", () => act(() => void vi.advanceTimersByTime(300))],
    ["a finger takes over", () => fireEvent.touchStart(document)],
  ])("holds a tapped tab until %s", (_, release) => {
    fireEvent.click(screen.getByRole("link", { name: "toast" }));
    scrollToTea();
    expect(current()).toBe("toast");
    release();
    scrollToTea();
    expect(current()).toBe("tea");
  });

  it.each([
    [false, "smooth"],
    [true, "auto"],
  ])("follows the scroll (reduced motion %s)", (reduced, behavior) => {
    vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
    const scrollRow = vi.fn();
    screen.getByRole("navigation").scrollTo = scrollRow;
    expect(current()).toBe("coffee");
    scrollToTea();
    expect(current()).toBe("tea");
    expect(scrollRow).toHaveBeenCalledWith(
      expect.objectContaining({ behavior }),
    );
  });
});
