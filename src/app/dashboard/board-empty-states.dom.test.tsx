// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import {
  AllCaughtUp,
  DisconnectedBanner,
  EmptyColumn,
  NoBoothsState,
} from "./board-empty-states";

describe("board empty states", () => {
  it("offers both booth set-up actions when the vendor has no booths", () => {
    render(<NoBoothsState loadError={false} />);
    expect(screen.getByText("No booths yet")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Add your first booth/ }),
    ).toHaveAttribute("href", "/dashboard/booths/new");
    expect(
      screen.getByRole("link", { name: /Set up for an event/ }),
    ).toHaveAttribute("href", "/dashboard/booths/new?mode=event");
  });

  it("says the board is caught up", () => {
    render(<AllCaughtUp />);
    expect(screen.getByText("All caught up")).toBeInTheDocument();
    expect(screen.getByText("No active orders. Standing by.")).toBeVisible();
  });

  it("renders a column placeholder as a compact empty state", () => {
    render(<EmptyColumn>No new orders</EmptyColumn>);
    expect(screen.getByText("No new orders")).toBeInTheDocument();
  });

  it("explains the reconnecting state and the offline state differently", () => {
    const { rerender } = render(<DisconnectedBanner />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Live updates interrupted",
    );
    rerender(<DisconnectedBanner offline />);
    expect(screen.getByRole("status")).toHaveTextContent("You're offline");
  });

  it("renders the notices as shared alerts in the warning colours", () => {
    const { container, rerender } = render(<DisconnectedBanner />);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("data-slot", "alert");
    expect(status).toHaveClass("text-warning");
    rerender(<NoBoothsState loadError />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("data-slot", "alert");
    expect(alert).toHaveTextContent("Couldn't load your current orders");
    expect(container.querySelector("[class*='amber']")).toBeNull();
  });
});
