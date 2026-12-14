// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NumbersDegradedBanner, OrderSection } from "./board-sections";

describe("OrderSection", () => {
  it("keeps the header row at 44px on coarse pointers", () => {
    render(
      <OrderSection
        label="Incoming"
        orders={[]}
        empty={<p>nothing</p>}
        renderCard={() => null}
      />,
    );
    const header = screen.getByRole("heading", { name: /Incoming/ })
      .parentElement as HTMLElement;
    expect(header).toHaveClass("pointer-coarse:min-h-11");
  });
});

describe("NumbersDegradedBanner", () => {
  it("is a shared alert", () => {
    render(<NumbersDegradedBanner />);
    expect(screen.getByRole("alert")).toHaveAttribute("data-slot", "alert");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Order numbers may be off. Refresh to retry.",
    );
  });
});
