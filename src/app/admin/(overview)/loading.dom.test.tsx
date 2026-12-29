// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import AdminOverviewLoading from "./loading";

describe("overview loading", () => {
  it("announces the overview skeleton", () => {
    render(<AdminOverviewLoading />);
    expect(screen.getAllByRole("status").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("heading", { name: "Overview" }),
    ).toBeInTheDocument();
  });
});
