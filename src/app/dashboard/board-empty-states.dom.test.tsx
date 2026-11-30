// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { AllCaughtUp, EmptyColumn, NoBoothsState } from "./board-empty-states";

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
});
