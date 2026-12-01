// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WalkupMenuSection } from "./walkup-menu-grid";
import userEvent from "@testing-library/user-event";
import { cartKey } from "@/lib/cart";
import { menuItemActionLabel } from "@/lib/utils";
import type { MenuItem } from "@/lib/types";

const add = menuItemActionLabel(false, false);
const customize = menuItemActionLabel(false, true);

const onToggleSoldOut = vi.fn();

function renderGrid(item: Partial<MenuItem>) {
  return render(
    <WalkupMenuSection
      boothCount={1}
      loading={false}
      menuItems={[
        {
          id: "1",
          name: "Teh",
          price_cents: 200,
          available: true,
          ...item,
        } as MenuItem,
      ]}
      cart={new Map()}
      remaining={{} as never}
      onDecrement={vi.fn()}
      onIncrement={vi.fn()}
      onAddClick={vi.fn()}
      onToggleSoldOut={onToggleSoldOut}
    />,
  );
}

describe("WalkupMenuSection", () => {
  it("offers Add when the item has no option groups", () => {
    renderGrid({});
    expect(screen.getByRole("button", { name: add })).toBeInTheDocument();
  });

  it("offers Add when every option group has no choices", () => {
    renderGrid({ option_groups: [{ id: "g", label: "Ice", choices: [] }] });
    expect(screen.getByRole("button", { name: add })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: customize }),
    ).not.toBeInTheDocument();
  });

  it("offers Customize when a group has choices", () => {
    renderGrid({
      option_groups: [
        { id: "g", label: "Ice", choices: [{ id: "c", label: "Less ice" }] },
      ],
    });
    expect(screen.getByRole("button", { name: customize })).toBeInTheDocument();
  });

  it("shows an unavailable item as sold out and not addable", () => {
    renderGrid({ available: false });
    expect(screen.getAllByText("Sold out").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Sold out" })).toBeDisabled();
  });

  it("toggles sold out from the shortcut", () => {
    renderGrid({});
    fireEvent.click(screen.getByRole("button", { name: "Mark sold out" }));
    expect(onToggleSoldOut).toHaveBeenCalled();
  });

  it("sizes the add control to a 44px hit area on coarse pointers", async () => {
    const user = userEvent.setup();
    renderGrid({});
    const button = screen.getByRole("button", { name: add });
    expect(button).toHaveClass("pointer-coarse:h-11");
    await user.pointer({ keys: "[TouchA]", target: button });
  });

  it("sizes the quantity steppers to a 44px hit area on coarse pointers", () => {
    render(
      <WalkupMenuSection
        boothCount={1}
        loading={false}
        menuItems={[
          {
            id: "1",
            name: "Teh",
            price_cents: 200,
            available: true,
          } as MenuItem,
        ]}
        cart={new Map([[cartKey("1"), { quantity: 1 }]]) as never}
        remaining={{} as never}
        onDecrement={vi.fn()}
        onIncrement={vi.fn()}
        onAddClick={vi.fn()}
        onToggleSoldOut={onToggleSoldOut}
      />,
    );
    expect(screen.getByRole("button", { name: "Remove one Teh" })).toHaveClass(
      "pointer-coarse:size-11",
    );
    expect(screen.getByRole("button", { name: "Add one Teh" })).toHaveClass(
      "pointer-coarse:size-11",
    );
  });

  it("offers to restock a sold-out item", () => {
    renderGrid({ available: false });
    expect(
      screen.getByRole("button", { name: "Back in stock" }),
    ).toBeInTheDocument();
  });

  it("keeps the restock button out of the faded wrapper", () => {
    renderGrid({ available: false });
    const button = screen.getByRole("button", { name: "Back in stock" });
    expect(button.closest(".opacity-60")).toBeNull();
    expect(
      screen.getByText("Sold out", { selector: "p" }).closest(".opacity-60"),
    ).not.toBeNull();
  });

  it("keeps the mark sold out button full width and touch sized", () => {
    renderGrid({});
    expect(screen.getByRole("button", { name: "Mark sold out" })).toHaveClass(
      "w-full",
      "pointer-coarse:h-11",
    );
  });
});
