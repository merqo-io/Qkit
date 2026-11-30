// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WalkupMenuSection } from "./walkup-menu-grid";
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

  it("offers to restock a sold-out item", () => {
    renderGrid({ available: false });
    expect(
      screen.getByRole("button", { name: "Back in stock" }),
    ).toBeInTheDocument();
  });
});
