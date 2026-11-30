// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { BoardSkeleton } from "./board-skeleton";
import { QueueDisplaySkeleton } from "./queue-display-skeleton";

describe("BoardSkeleton", () => {
  it("announces one busy status and keeps placeholders out of the tree", () => {
    const { container } = render(<BoardSkeleton />);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Loading");
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it("lays out three columns at lg, two of them hidden below it", () => {
    render(<BoardSkeleton />);
    const columns = screen.getAllByTestId("board-skeleton-column");
    expect(columns).toHaveLength(3);
    expect(columns[0].className).not.toContain("hidden");
    expect(columns[1].className).toContain("hidden lg:block");
    expect(columns[2].className).toContain("hidden lg:block");
    expect(columns[0].parentElement?.className).toContain("lg:grid-cols-3");
  });
});

describe("QueueDisplaySkeleton", () => {
  it("is a dark busy status with the Preparing and Ready columns", () => {
    render(<QueueDisplaySkeleton />);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status.className).toContain("dark");
    expect(status).toHaveTextContent("Loading");
    expect(screen.getAllByTestId("queue-skeleton-column")).toHaveLength(2);
  });
});
