// @vitest-environment jsdom
import { expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Wordmark } from "./wordmark";

it("renders the QKit letters with the accent on the Q", () => {
  const { container } = render(<Wordmark />);
  expect(container).toHaveTextContent("QKit");
  const accent = container.querySelector("span > span");
  expect(accent).toHaveTextContent("Q");
  expect(accent).toHaveClass("text-primary");
});

it("sets the type size from the size prop and keeps display styling", () => {
  const { container } = render(<Wordmark size="lg" />);
  expect(container.firstElementChild).toHaveClass(
    "font-display",
    "font-semibold",
    "tracking-tight",
    "text-2xl",
  );
});
