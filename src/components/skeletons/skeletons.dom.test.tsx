// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { BoardSkeleton } from "./board-skeleton";
import { LoadingRegion } from "./loading-region";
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

describe("LoadingRegion", () => {
  it("puts contentClassName on the element that directly wraps the placeholders", () => {
    render(
      <LoadingRegion contentClassName="space-y-6">
        <span data-testid="placeholder" />
      </LoadingRegion>,
    );
    const wrapper = screen.getByTestId("placeholder").parentElement;
    expect(wrapper).toHaveAttribute("aria-hidden", "true");
    expect(wrapper?.className).toContain("space-y-6");
    expect(wrapper?.className).not.toContain("contents");
  });

  it("falls back to a transparent wrapper without contentClassName", () => {
    render(
      <LoadingRegion>
        <span data-testid="placeholder" />
      </LoadingRegion>,
    );
    expect(screen.getByTestId("placeholder").parentElement?.className).toBe(
      "contents",
    );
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
