// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { PlacedAgo } from "./placed-ago";

describe("PlacedAgo", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("says how long ago the order was placed, and moves on", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-07-04T00:05:10Z"));
    render(<PlacedAgo placedAt="2026-07-04T00:00:00Z" />);
    expect(await screen.findByText("5 min ago")).toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(60_000);
    expect(await screen.findByText("6 min ago")).toBeInTheDocument();
  });
});
