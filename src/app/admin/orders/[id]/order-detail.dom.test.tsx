// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { OrderDetail, type OrderDetailData } from "./order-detail";

const NOW = Date.parse("2026-12-01T00:10:00Z");

function detail(over: Partial<OrderDetailData["order"]> = {}): OrderDetailData {
  return {
    order: {
      id: "o1",
      booth_id: "b1",
      order_number: "0042",
      customer_name: "Alice Tan",
      items: [{ menuItemId: "m", name: "Kopi", price_cents: 150, quantity: 2 }],
      status: "preparing",
      total_cents: 300,
      discount_code: null,
      discount_label: null,
      discount_cents: 0,
      payment_status: "pending",
      payment_method_kind: "paynow",
      paid_at: null,
      print_status: "queued",
      print_status_updated_at: "2026-12-01T00:05:00Z",
      created_at: "2026-12-01T00:00:00Z",
      ready_at: null,
      completed_at: null,
      updated_at: "2026-12-01T00:05:00Z",
      source: "qr",
      auto_completed: false,
      cancel_reason: null,
      ...over,
    },
    booth: {
      id: "b1",
      vendor_id: "v1",
      name: "Kopitiam Cart",
      payment: { kind: "paykit" },
      paykit_booking_id: "pk_1",
      print_enabled: true,
    },
    vendorName: "Kopi Stall",
    customerNumber: "0042",
    events: [],
    notification: null,
    subs: [
      {
        endpoint: "https://push.example.com/secret-token-9999",
        tag: "ready",
        created_at: "2026-12-01T00:00:00Z",
      },
    ],
    opsEvents: [],
    vendorNames: new Map(),
  } as OrderDetailData;
}

describe("OrderDetail", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("shows the customer-facing number when it differs", () => {
    render(
      <OrderDetail
        detail={{ ...detail(), customerNumber: "001" }}
        nowMs={NOW}
      />,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Order #0042 (customer sees #001)",
    );
  });

  it("does not repeat the number when it matches", () => {
    render(<OrderDetail detail={detail()} nowMs={NOW} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /^Order #0042$/,
    );
  });

  it("links to printkit history when the booth prints", () => {
    vi.stubEnv("NEXT_PUBLIC_PRINTKIT_URL", "https://printkit.example.com");
    render(<OrderDetail detail={detail()} nowMs={NOW} />);
    const link = screen.getByRole("link", { name: "Open in printkit" });
    expect(link).toHaveAttribute(
      "href",
      "https://printkit.example.com/dashboard/history",
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("hides the printkit link when the env var is missing or invalid", () => {
    vi.stubEnv("NEXT_PUBLIC_PRINTKIT_URL", "");
    const { unmount } = render(<OrderDetail detail={detail()} nowMs={NOW} />);
    expect(screen.queryByRole("link", { name: "Open in printkit" })).toBeNull();
    expect(screen.getByText("Print status")).toBeVisible();
    unmount();
    vi.stubEnv("NEXT_PUBLIC_PRINTKIT_URL", "not a url");
    render(<OrderDetail detail={detail()} nowMs={NOW} />);
    expect(screen.queryByRole("link", { name: "Open in printkit" })).toBeNull();
  });

  it("hides the printkit link when there is no print activity", () => {
    vi.stubEnv("NEXT_PUBLIC_PRINTKIT_URL", "https://printkit.example.com");
    const d = detail({ print_status: "not_required" });
    d.booth = { ...d.booth!, print_enabled: false };
    render(<OrderDetail detail={d} nowMs={NOW} />);
    expect(screen.queryByRole("link", { name: "Open in printkit" })).toBeNull();
  });

  it("renders every section with explicit empty states", () => {
    render(<OrderDetail detail={detail()} nowMs={NOW} />);
    for (const title of [
      "Status timeline",
      "Payment",
      "Print",
      "Alerts",
      "Discount",
      "Items",
      "Ops events",
    ])
      expect(screen.getByRole("heading", { name: title })).toBeVisible();
    expect(screen.getByText("No status events recorded.")).toBeVisible();
    expect(screen.getByText("No discount applied.")).toBeVisible();
    expect(screen.getByText("No ops events for this order.")).toBeVisible();
    expect(screen.getByText("2 x Kopi")).toBeVisible();
  });

  it("shows the payment note as the section description", () => {
    render(<OrderDetail detail={detail()} nowMs={NOW} />);
    expect(
      screen.getByText(/Live paykit state is not checked here/),
    ).toBeVisible();
  });

  it("labels timeline gaps as elapsed time since the previous event", () => {
    const data = detail();
    data.events = [
      {
        id: "e1",
        from_status: null,
        to_status: "pending",
        actor: null,
        created_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "e2",
        from_status: "pending",
        to_status: "confirmed",
        actor: null,
        created_at: "2026-12-01T00:07:00Z",
      },
    ];
    render(<OrderDetail detail={data} nowMs={NOW} />);
    expect(screen.getByText(/\(\+7 min\)/)).toBeVisible();
    expect(screen.queryByText(/min ago\)/)).toBeNull();
  });

  it("labels payment as QKit's copy and links the vendor", () => {
    render(<OrderDetail detail={detail()} nowMs={NOW} />);
    expect(screen.getByText(/QKit's copy of the payment state/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Kopi Stall" })).toHaveAttribute(
      "href",
      "/admin/vendors/v1",
    );
  });

  it("warns on a label queued over 2 minutes", () => {
    render(<OrderDetail detail={detail()} nowMs={NOW} />);
    expect(screen.getByText(/queued for over 2 minutes/)).toBeVisible();
  });

  it("masks the customer name and push endpoint", () => {
    const { container } = render(<OrderDetail detail={detail()} nowMs={NOW} />);
    expect(container.textContent).toContain("A***");
    expect(container.textContent).not.toContain("Alice");
    expect(container.innerHTML).not.toContain("?t=");
    expect(screen.queryByText("Customer status page")).toBeNull();
    expect(screen.queryByText("Printkit location id")).toBeNull();
    expect(container.textContent).not.toContain("secret-token");
  });

  it("shows the discount when one was applied", () => {
    render(
      <OrderDetail
        detail={detail({ discount_code: "SAVE5", discount_cents: 500 })}
        nowMs={NOW}
      />,
    );
    expect(screen.getByText("SAVE5")).toBeVisible();
  });
});
