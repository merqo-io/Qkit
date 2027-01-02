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

function fire(event = () => fireEvent.scroll(document)) {
  act(() => void event());
  act(() => void vi.advanceTimersByTime(20));
}
function scrollToTea() {
  Object.assign(tops, { "section-coffee": -500, "section-tea": 10 });
  fire();
}
const pageEnd = () => void vi.stubGlobal("scrollY", 100);
const underRow = () =>
  void Object.assign(tops, { nav: 100, "section-tea": 120 });
const besideColumn = () => {
  screen.getByRole("navigation").style.flexDirection = "column";
  Object.assign(tops, { nav: 500, "section-tea": 100 });
};

let view: ReturnType<typeof render>;
beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(tops, { nav: 0, "section-coffee": 0, "section-tea": 500 });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const bottom = this.tagName === "NAV" ? tops.nav : 0;
      return { top: tops[this.id] ?? 1000, bottom } as DOMRect;
    },
  );
  view = render(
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
    expect(scrollRow.mock.lastCall![0]).toMatchObject({ behavior });
  });

  it.each<[string, () => void, string, (() => boolean)?]>([
    ["the last one at the page's end", pageEnd, "toast"],
    ["one just under a row of tabs", underRow, "tea"],
    ["by the window top beside a column", besideColumn, "coffee"],
    [
      "the one a resize brings up",
      underRow,
      "tea",
      () => fireEvent.resize(window),
    ],
  ])("picks %s, then stops listening", (_, arrange, expected, event) => {
    const removed = vi.spyOn(window, "removeEventListener");
    arrange();
    fire(event);
    expect(current()).toBe(expected);
    view.unmount();
    expect(removed).toHaveBeenCalledWith("resize", expect.any(Function));
  });
});
