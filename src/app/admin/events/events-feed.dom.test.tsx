// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { EventsFeed } from "./events-feed";

describe("EventsFeed", () => {
  it("shows an explicit empty state", () => {
    render(<EventsFeed events={[]} />);
    expect(screen.getByText("No ops events in this window.")).toBeVisible();
  });

  it("renders vendor, code and an order link for uuid refs", () => {
    render(
      <EventsFeed
        events={[
          {
            id: 1,
            at: "2026-12-01T00:00:00Z",
            kind: "action_error",
            vendorId: "v1",
            vendorName: "Kopi Stall",
            code: "boom",
            ref: "o1",
            orderHref: "/admin/orders/o1",
          },
        ]}
      />,
    );
    expect(screen.getByText("boom")).toBeVisible();
    expect(screen.getByRole("link", { name: "Kopi Stall" })).toHaveAttribute(
      "href",
      "/admin/vendors/v1",
    );
    expect(screen.getByRole("link", { name: "View order" })).toHaveAttribute(
      "href",
      "/admin/orders/o1",
    );
  });
});
