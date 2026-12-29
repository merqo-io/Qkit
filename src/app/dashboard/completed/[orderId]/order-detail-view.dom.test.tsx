// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { OrderDetailView } from "./order-detail-view";
import type {
  OrderDetail,
  OrderDetailRow,
} from "@/lib/vendor-orders/order-detail";

function detail(overrides: Partial<OrderDetailRow> = {}): OrderDetail {
  const order: OrderDetailRow = {
    id: "o1",
    booth_id: "b1",
    order_number: "0042",
    customer_name: "Mei",
    items: [],
    status: "completed",
    total_cents: 900,
    discount_code: null,
    discount_label: "Opening promo",
    discount_cents: 100,
    payment_status: "confirmed",
    payment_method_kind: "paynow",
    paid_at: "2026-07-01T02:03:00.000Z",
    print_status: "printed",
    print_status_updated_at: "2026-07-01T02:01:00.000Z",
    created_at: "2026-07-01T02:00:00.000Z",
    ready_at: null,
    completed_at: null,
    source: "qr",
    cancel_reason: null,
    ...overrides,
  };
  return {
    order,
    boothName: "Coffee Cart",
    items: [
      {
        menuItemId: "m1",
        name: "Latte",
        price_cents: 500,
        quantity: 2,
        options: [{ group: "Size", choice: "Large" }],
      },
    ],
    eventsFailed: false,
    timeline: [
      { key: "placed", status: "placed", at: "2026-07-01T02:00:00.000Z" },
      { key: "1", status: "completed", at: "2026-07-01T02:10:00.000Z" },
    ],
  };
}

describe("OrderDetailView", () => {
  it("renders items, payment mirror, timeline and the back link", () => {
    render(
      <OrderDetailView
        detail={detail()}
        numberLabel="007"
        printkitUrl="https://print.example.com/dashboard/history"
      />,
    );
    expect(screen.getByText("Order #007")).toBeTruthy();
    expect(screen.getByText("Coffee Cart")).toBeTruthy();
    expect(screen.getByText("2 x Latte")).toBeTruthy();
    expect(screen.getByText("Size: Large")).toBeTruthy();
    expect(screen.getByText("Opening promo")).toBeTruthy();
    expect(screen.getByText("QR")).toBeTruthy();
    expect(screen.getByText("Payment confirmed")).toBeTruthy();
    expect(screen.getByText("Order placed")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Back to Insights" })
        .getAttribute("href"),
    ).toBe("/dashboard/insights?view=orders");
    expect(
      screen
        .getByRole("link", { name: "Open in printkit" })
        .getAttribute("href"),
    ).toBe("https://print.example.com/dashboard/history");
  });

  it("shows the pay ref only for an order that has a pay code", () => {
    const { unmount } = render(
      <OrderDetailView
        detail={detail({ order_number: null, pay_code: "KTQD" })}
        numberLabel={null}
        printkitUrl={null}
      />,
    );
    expect(screen.getByText("Pay ref")).toBeTruthy();
    expect(screen.getByText("KTQD-01JUL")).toBeTruthy();
    unmount();
    render(
      <OrderDetailView
        detail={detail()}
        numberLabel="007"
        printkitUrl={null}
      />,
    );
    expect(screen.queryByText("Pay ref")).toBeNull();
  });

  it("shows print status but no link without a printkit url", () => {
    render(
      <OrderDetailView
        detail={detail()}
        numberLabel="007"
        printkitUrl={null}
      />,
    );
    expect(screen.getByText("Printing")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Open in printkit" })).toBeNull();
  });

  it("hides the print section when the order has no print activity", () => {
    render(
      <OrderDetailView
        detail={detail({ print_status: "not_required" })}
        numberLabel={null}
        printkitUrl="https://print.example.com/dashboard/history"
      />,
    );
    expect(screen.queryByText("Printing")).toBeNull();
    expect(screen.getByText("Order")).toBeTruthy();
  });

  it("explains a timeline with no recorded changes", () => {
    const d = detail();
    d.timeline = [d.timeline[0]];
    render(<OrderDetailView detail={d} numberLabel="1" printkitUrl={null} />);
    expect(
      screen.getByText("No status changes were recorded for this order."),
    ).toBeTruthy();
  });

  it("surfaces a status history load failure instead of the empty note", () => {
    const d = detail();
    d.timeline = [d.timeline[0]];
    d.eventsFailed = true;
    render(<OrderDetailView detail={d} numberLabel="1" printkitUrl={null} />);
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not load the status history",
    );
    expect(screen.queryByText(/No status changes/)).toBeNull();
  });

  it("shows the cancel reason for cancelled orders", () => {
    render(
      <OrderDetailView
        detail={detail({ status: "cancelled", cancel_reason: "no_show" })}
        numberLabel="1"
        printkitUrl={null}
      />,
    );
    expect(screen.getByText("Customer did not collect")).toBeTruthy();
  });

  it("heads a cancelled order that never got a number as Order", () => {
    render(
      <OrderDetailView
        detail={detail({
          order_number: null,
          status: "cancelled",
          cancel_reason: "unpaid",
          payment_status: "pending",
        })}
        numberLabel={null}
        printkitUrl={null}
      />,
    );
    expect(screen.getByText("Order")).toBeTruthy();
    expect(screen.queryByText(/Order #/)).toBeNull();
  });

  it("reads Not paid, not waiting, for a cancelled order that was never paid", () => {
    const view = (status: "cancelled" | "pending") => (
      <OrderDetailView
        detail={detail({ status, payment_status: "pending" })}
        numberLabel="1"
        printkitUrl={null}
      />
    );
    const { unmount } = render(view("cancelled"));
    expect(screen.getByText("Not paid")).toBeTruthy();
    expect(screen.queryByText("Waiting for payment")).toBeNull();
    unmount();
    render(view("pending"));
    expect(screen.getByText("Waiting for payment")).toBeTruthy();
  });

  it("shows the gap between steps and the total for a finished order", () => {
    const d = detail();
    d.timeline = [
      { key: "placed", status: "placed", at: "2026-07-01T02:00:00.000Z" },
      { key: "1", status: "preparing", at: "2026-07-01T02:04:20.000Z" },
      { key: "2", status: "completed", at: "2026-07-01T03:05:20.000Z" },
    ];
    render(<OrderDetailView detail={d} numberLabel="1" printkitUrl={null} />);
    expect(screen.getByText("4m 20s after previous")).toBeTruthy();
    expect(screen.getByText("1h 1m after previous")).toBeTruthy();
    expect(screen.getByText("1h 5m from placed to Completed")).toBeTruthy();
  });

  it("marks the cancelled step distinctly and omits the placed-to-done total", () => {
    const d = detail({ status: "cancelled", cancel_reason: "vendor" });
    d.timeline = [
      { key: "placed", status: "placed", at: "2026-07-01T02:00:00.000Z" },
      { key: "1", status: "cancelled", at: "2026-07-01T02:03:00.000Z" },
    ];
    const { container } = render(
      <OrderDetailView detail={d} numberLabel="1" printkitUrl={null} />,
    );
    const marked = container.querySelectorAll('li[data-cancelled="true"]');
    expect(marked).toHaveLength(1);
    expect(marked[0].textContent).toContain("Cancelled");
    expect(marked[0].textContent).toContain("3m after previous");
    expect(screen.queryByText(/from placed to/)).toBeNull();
  });
});
