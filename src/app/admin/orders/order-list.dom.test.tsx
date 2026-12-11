// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { OrderList } from "./order-list";

describe("OrderList", () => {
  it("distinguishes an empty search from no orders", () => {
    const { rerender } = render(
      <OrderList rows={[]} searched unsearchable={false} />,
    );
    expect(screen.getByText("No orders match.")).toBeVisible();
    rerender(<OrderList rows={[]} searched={false} unsearchable={false} />);
    expect(screen.getByText("No orders yet.")).toBeVisible();
    rerender(<OrderList rows={[]} searched unsearchable />);
    expect(
      screen.getByText("Search by order number or order id."),
    ).toBeVisible();
  });

  it("warns when the booth search hit its cap", () => {
    const { rerender } = render(
      <OrderList rows={[]} searched unsearchable={false} boothCapped />,
    );
    expect(
      screen.getByText("More than 100 booths matched, refine your search."),
    ).toBeVisible();
    rerender(<OrderList rows={[]} searched unsearchable={false} />);
    expect(screen.queryByText(/booths matched/)).toBeNull();
  });

  it("links each order to its inspector page", () => {
    render(
      <OrderList
        searched={false}
        unsearchable={false}
        rows={[
          {
            id: "o1",
            booth_id: "b1",
            boothName: "Kopitiam Cart",
            order_number: "0042",
            customerNumber: null,
            status: "ready",
            total_cents: 450,
            payment_status: "paid",
            print_status: "sent",
            created_at: "2026-12-01T00:00:00Z",
          },
        ]}
      />,
    );
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/admin/orders/o1",
    );
    expect(screen.getByText(/Kopitiam Cart/)).toBeVisible();
  });

  it("shows the customer-facing number only when it differs", () => {
    const base = {
      booth_id: "b1",
      boothName: "Kopitiam Cart",
      status: "ready",
      total_cents: 450,
      payment_status: "paid",
      print_status: "sent",
      created_at: "2026-12-01T00:00:00Z",
    };
    render(
      <OrderList
        searched={false}
        unsearchable={false}
        rows={[
          { ...base, id: "o1", order_number: "0051", customerNumber: "001" },
          { ...base, id: "o2", order_number: "0052", customerNumber: "0052" },
        ]}
      />,
    );
    expect(screen.getByText(/customer sees #001/)).toBeVisible();
    expect(screen.getAllByText(/customer sees/)).toHaveLength(1);
  });
});
