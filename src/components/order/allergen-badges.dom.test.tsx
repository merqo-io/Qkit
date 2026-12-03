// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { AllergenBadges } from "./allergen-badges";

describe("AllergenBadges", () => {
  it("renders nothing without tags", () => {
    const { container } = render(<AllergenBadges tags={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("gives each trigger a 44px minimum on coarse pointers", () => {
    render(<AllergenBadges tags={["dairy", "peanuts"]} />);
    for (const tag of ["dairy", "peanuts"]) {
      const trigger = screen.getByRole("button", { name: `Contains ${tag}` });
      expect(trigger).toHaveClass(
        "pointer-coarse:min-h-11",
        "pointer-coarse:min-w-11",
      );
    }
  });
});
