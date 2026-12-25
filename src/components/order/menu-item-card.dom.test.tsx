// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MenuItemCard } from "./menu-item-card";
import type { MenuItem } from "@/lib/types";

vi.mock("@/components/widgets/zoomable-image", () => ({
  ZoomableImage: ({ alt }: { alt: string }) => (
    <div role="img" aria-label={alt} />
  ),
}));

function renderCard(item: Partial<MenuItem>, closed = false) {
  return render(
    <MenuItemCard
      item={
        {
          id: "1",
          name: "Teh",
          price_cents: 200,
          available: true,
          ...item,
        } as MenuItem
      }
      plainQuantity={undefined}
      configuredInCart={0}
      left={null}
      held={false}
      closed={closed}
      onAdd={() => {}}
      onIncrement={() => {}}
      onDecrement={() => {}}
    />,
  );
}

describe("MenuItemCard", () => {
  it("renders no image when the item has no photo", () => {
    renderCard({});
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("Teh")).toBeInTheDocument();
  });

  it("renders the photo when the item has one", () => {
    renderCard({ image_url: "https://example.com/teh.webp" });
    expect(screen.getByRole("img", { name: "Teh" })).toBeInTheDocument();
  });

  it("offers Add when option_groups is empty", () => {
    renderCard({ option_groups: [] });
    expect(screen.getByRole("button", { name: "Add" })).toBeInTheDocument();
  });

  it("offers Add when every option group has no choices", () => {
    renderCard({ option_groups: [{ id: "g", label: "Ice", choices: [] }] });
    expect(screen.getByRole("button", { name: "Add" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Customize" }),
    ).not.toBeInTheDocument();
  });

  it("offers Customize when a group has choices", () => {
    renderCard({
      option_groups: [
        { id: "g", label: "Ice", choices: [{ id: "c", label: "Less ice" }] },
      ],
    });
    expect(
      screen.getByRole("button", { name: "Customize" }),
    ).toBeInTheDocument();
  });

  it("greys out an unavailable item as sold out and disables Add", () => {
    renderCard({ available: false });
    expect(screen.getAllByText("Sold out").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Sold out" })).toBeDisabled();
  });

  it("drops the Add control while the booth is closed or paused", () => {
    renderCard({}, true);
    expect(
      screen.queryByRole("button", { name: "Add" }),
    ).not.toBeInTheDocument();
  });

  it("dims the photo of a sold-out item and leaves its text alone", () => {
    renderCard({
      available: false,
      image_url: "https://example.com/teh.webp",
    });
    expect(screen.getByRole("img", { name: "Teh" }).parentElement).toHaveClass(
      "opacity-50",
    );
    let node: HTMLElement | null = screen.getByText("Teh");
    while (node) {
      expect(node.className).not.toMatch(/opacity-/);
      node = node.parentElement;
    }
  });
});
