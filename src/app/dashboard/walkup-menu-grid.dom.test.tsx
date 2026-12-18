// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WalkupMenuSection } from "./walkup-menu-grid";
import { cartKey } from "@/lib/cart";
import type { MenuCategory, MenuItem } from "@/lib/types";

function item(over: Partial<MenuItem> & { id: string }): MenuItem {
  return {
    name: `Item ${over.id}`,
    price_cents: 200,
    available: true,
    ...over,
  } as MenuItem;
}

interface RenderOpts {
  items?: MenuItem[];
  categories?: MenuCategory[];
  cart?: Map<string, unknown>;
  remaining?: Record<string, number>;
}

function setup({ items, categories, cart, remaining }: RenderOpts = {}) {
  const handlers = {
    onDecrement: vi.fn(),
    onAddClick: vi.fn(),
    onToggleSoldOut: vi.fn(),
  };
  render(
    <WalkupMenuSection
      boothCount={1}
      loading={false}
      menuItems={items ?? [item({ id: "1", name: "Teh" })]}
      categories={categories}
      cart={(cart ?? new Map()) as never}
      remaining={(remaining ?? {}) as never}
      {...handlers}
    />,
  );
  return handlers;
}

const CATEGORIES: MenuCategory[] = [
  { id: "d", label: "Drinks" },
  { id: "f", label: "Mains" },
];

const SECTIONED = [
  item({ id: "1", name: "Teh", category: "d" }),
  item({ id: "2", name: "Rice", category: "f" }),
];

describe("WalkupMenuSection", () => {
  it("adds one item on tap", async () => {
    const h = setup();
    await userEvent.click(screen.getByRole("button", { name: "Teh" }));
    expect(h.onAddClick).toHaveBeenCalledWith(
      expect.objectContaining({ id: "1" }),
    );
  });

  it("routes a tap on an item with choices to the same add handler", async () => {
    const h = setup({
      items: [
        item({
          id: "1",
          name: "Teh",
          option_groups: [
            { id: "g", label: "Ice", choices: [{ id: "c", label: "Less" }] },
          ],
        }),
      ],
    });
    await userEvent.click(screen.getByRole("button", { name: "Teh" }));
    expect(h.onAddClick).toHaveBeenCalledTimes(1);
  });

  it("shows a quantity badge and a minus control for an item in the cart", async () => {
    const h = setup({
      cart: new Map([[cartKey("1"), { menuItemId: "1", quantity: 3 }]]),
    });
    expect(screen.getByTestId("qty-1")).toHaveTextContent("3");
    const minus = screen.getByRole("button", { name: "Remove one Teh" });
    expect(minus).toHaveClass("pointer-coarse:size-11");
    await userEvent.click(minus);
    expect(h.onDecrement).toHaveBeenCalledWith(cartKey("1"));
  });

  it("greys out a sold-out item and disables it", () => {
    setup({ items: [item({ id: "1", name: "Teh", available: false })] });
    expect(
      screen.getByRole("button", { name: "Teh (sold out)" }),
    ).toBeDisabled();
    expect(screen.getByText("Sold out")).toBeInTheDocument();
  });

  it("treats an item with no stock left as sold out", () => {
    setup({ remaining: { "1": 0 } });
    expect(
      screen.getByRole("button", { name: "Teh (sold out)" }),
    ).toBeDisabled();
  });

  it("shares one row between the booth select slot and Manage stock", () => {
    render(
      <WalkupMenuSection
        boothCount={2}
        loading={false}
        menuItems={[item({ id: "1", name: "Teh" })]}
        cart={new Map() as never}
        remaining={{} as never}
        onDecrement={vi.fn()}
        onAddClick={vi.fn()}
        onToggleSoldOut={vi.fn()}
        boothSelect={<select aria-label="Booth" />}
      />,
    );
    const row = screen.getByRole("combobox", { name: "Booth" }).parentElement;
    expect(
      within(row as HTMLElement).getByRole("button", { name: "Manage stock" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Items")).not.toBeInTheDocument();
  });

  it("has no per-card sold-out button", () => {
    setup();
    expect(
      screen.queryByRole("button", { name: "Mark sold out" }),
    ).not.toBeInTheDocument();
  });

  it("marks cards in Manage stock mode with the warning tokens", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Manage stock" }));
    const card = screen.getByRole("button", { name: "Teh: mark sold out" });
    expect(card).toHaveClass("border-warning/60");
    expect(document.body.innerHTML).not.toMatch(/amber/);
  });

  it("flips sold out on tap in Manage stock mode instead of adding", async () => {
    const h = setup();
    await userEvent.click(screen.getByRole("button", { name: "Manage stock" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Teh: mark sold out" }),
    );
    expect(h.onToggleSoldOut).toHaveBeenCalledWith(
      expect.objectContaining({ id: "1" }),
    );
    expect(h.onAddClick).not.toHaveBeenCalled();
  });

  it("does not offer to restock an item that is only sold out by its count", async () => {
    const h = setup({ remaining: { "1": 0 } });
    await userEvent.click(screen.getByRole("button", { name: "Manage stock" }));
    const card = screen.getByRole("button", { name: "Teh: sold out (0 left)" });
    expect(card).toBeDisabled();
    expect(screen.getByText("Sold out (0 left)")).toBeInTheDocument();
    await userEvent.click(card);
    expect(h.onToggleSoldOut).not.toHaveBeenCalled();
  });

  it("lets a sold-out item be restocked in Manage stock mode", async () => {
    const h = setup({
      items: [item({ id: "1", name: "Teh", available: false })],
    });
    await userEvent.click(screen.getByRole("button", { name: "Manage stock" }));
    const card = screen.getByRole("button", { name: "Teh: back in stock" });
    expect(card).toBeEnabled();
    await userEvent.click(card);
    expect(h.onToggleSoldOut).toHaveBeenCalled();
  });

  it("renders a side rail entry and a chip per section, with no All chip", () => {
    setup({ items: SECTIONED, categories: CATEGORIES });
    const rail = screen.getByRole("navigation", { name: "Menu sections" });
    expect(
      within(rail).getByRole("button", { name: "Drinks" }),
    ).toBeInTheDocument();
    expect(
      within(rail).getByRole("button", { name: "Mains" }),
    ).toBeInTheDocument();
    expect(
      within(rail).queryByRole("button", { name: "All" }),
    ).not.toBeInTheDocument();
  });

  it("renders a chip per section and a heading for each, with no All chip", () => {
    setup({ items: SECTIONED, categories: CATEGORIES });
    const chips = screen.getByRole("group", { name: "Menu sections" });
    expect(
      within(chips).getByRole("button", { name: "Drinks" }),
    ).toBeInTheDocument();
    expect(
      within(chips).getByRole("button", { name: "Mains" }),
    ).toBeInTheDocument();
    expect(
      within(chips).queryByRole("button", { name: "All" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Drinks" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Mains" })).toBeInTheDocument();
  });

  it("scrolls to a section heading when its chip is tapped and keeps every section rendered", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    setup({ items: SECTIONED, categories: CATEGORIES });
    await userEvent.click(
      within(screen.getByRole("group", { name: "Menu sections" })).getByRole(
        "button",
        { name: "Mains" },
      ),
    );
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(
      screen.getByRole("heading", { name: "Mains" }),
    );
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "start",
      behavior: "smooth",
    });
    expect(screen.getByRole("button", { name: "Teh" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rice" })).toBeInTheDocument();
  });

  it("jumps to a section and marks it active when its rail entry is clicked", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    setup({ items: SECTIONED, categories: CATEGORIES });
    const rail = screen.getByRole("navigation", { name: "Menu sections" });
    await userEvent.click(within(rail).getByRole("button", { name: "Mains" }));
    expect(scrollIntoView.mock.contexts[0]).toBe(
      screen.getByRole("heading", { name: "Mains" }),
    );
    expect(within(rail).getByRole("button", { name: "Mains" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("hides the chip row for an uncategorised booth", () => {
    setup();
    expect(
      screen.queryByRole("group", { name: "Menu sections" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Menu sections" }),
    ).not.toBeInTheDocument();
  });

  it("hides the chip row when every item falls in one section", () => {
    setup({
      items: [item({ id: "1", name: "Teh", category: "d" })],
      categories: CATEGORIES,
    });
    expect(
      screen.queryByRole("group", { name: "Menu sections" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Menu sections" }),
    ).not.toBeInTheDocument();
  });

  describe("search", () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        item({ id: `m${i}`, name: `Dish ${i}` }),
      );

    it("is hidden for 12 items or fewer", () => {
      setup({ items: many(12) });
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    });

    it("appears above 12 items and filters by name", async () => {
      setup({ items: [...many(12), item({ id: "x", name: "Teh Tarik" })] });
      await userEvent.type(screen.getByRole("searchbox"), "tarik");
      expect(
        screen.getByRole("button", { name: "Teh Tarik" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Dish 0" }),
      ).not.toBeInTheDocument();
    });

    it("says so when nothing matches", async () => {
      setup({ items: many(13) });
      await userEvent.type(screen.getByRole("searchbox"), "zzz");
      expect(screen.getByText("No items match.")).toBeInTheDocument();
    });
  });
});
