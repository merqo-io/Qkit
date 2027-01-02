// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { OrderMenu } from "@/components/order/order-menu";

const item = (id: string) => ({
  id,
  name: id,
  description: "",
  available: true,
});
const sections = ["coffee", "tea", "toast"].map((id) => ({
  id,
  label: id,
  items: [item(id)],
}));

const tops: Record<string, number> = {};
const current = () =>
  screen
    .getAllByRole("link")
    .find((link) => link.getAttribute("aria-current") === "true")?.textContent;

function scrollTo(next: Record<string, number>) {
  Object.assign(tops, next);
  act(() => {
    fireEvent.scroll(document);
    vi.advanceTimersByTime(20);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(tops, {
    "section-coffee": 0,
    "section-tea": 500,
    "section-toast": 1000,
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      return { top: tops[this.id] ?? 0, bottom: 0 } as DOMRect;
    },
  );
  render(
    <OrderMenu
      sections={sections}
      menuItems={sections.flatMap((s) => s.items)}
      renderItemCard={(it) => <p key={it.id}>{it.name}</p>}
    />,
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("menu section tabs", () => {
  it("marks the tab of the section on screen as it changes on scroll", () => {
    expect(current()).toBe("coffee");
    scrollTo({ "section-coffee": -500, "section-tea": 10 });
    expect(current()).toBe("tea");
  });

  it("holds a tapped tab while the page scrolls through the ones between", () => {
    fireEvent.click(screen.getByRole("link", { name: "toast" }));
    expect(current()).toBe("toast");
    scrollTo({ "section-coffee": -500, "section-tea": 10 });
    expect(current()).toBe("toast");
    act(() => vi.advanceTimersByTime(300));
    scrollTo({ "section-coffee": -600, "section-tea": 0 });
    expect(current()).toBe("tea");
  });

  it("follows the finger as soon as the customer takes the scroll back", () => {
    fireEvent.click(screen.getByRole("link", { name: "toast" }));
    fireEvent.touchStart(document);
    scrollTo({ "section-coffee": -500, "section-tea": 10 });
    expect(current()).toBe("tea");
  });

  it("scrolls the tab row, not the page, to the current tab", () => {
    const scrollRow = vi.fn();
    const nav = screen.getByRole("navigation", { name: "Menu sections" });
    nav.scrollTo = scrollRow;
    scrollTo({ "section-coffee": -500, "section-tea": 10 });
    expect(scrollRow).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: "smooth" }),
    );
  });

  it("moves the tab row at once under reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const scrollRow = vi.fn();
    screen.getByRole("navigation", { name: "Menu sections" }).scrollTo =
      scrollRow;
    scrollTo({ "section-coffee": -500, "section-tea": 10 });
    expect(scrollRow).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: "auto" }),
    );
    vi.unstubAllGlobals();
  });
});
