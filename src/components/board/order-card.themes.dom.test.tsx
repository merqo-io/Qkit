// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TooltipProvider } from "@merqo/ui/primitives";
import { OrderCard } from "./order-card";
import type { BoardOrder } from "@/lib/types";

vi.mock("@/app/dashboard/order-advance-actions", () => ({
  advanceOrder: vi.fn(),
  revertOrderAdvance: vi.fn(),
  restoreAutoCompleted: vi.fn(),
  reprintLabel: vi.fn(),
}));
vi.mock("@/app/dashboard/order-cancel-actions", () => ({
  cancelOrder: vi.fn(),
  markOrderNoShow: vi.fn(),
  bumpOrder: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

function makeOrder(overrides: Partial<BoardOrder> = {}): BoardOrder {
  return {
    id: "o1",
    booth_id: "b1",
    order_number: "0007",
    customer_name: "Ada",
    items: [
      {
        menuItemId: "m1",
        name: "Kopi O",
        price_cents: 350,
        quantity: 2,
        options: [{ group: "Sugar", choice: "Less sweet" }],
      },
    ],
    status: "preparing",
    total_cents: 700,
    discount_code: null,
    discount_cents: 0,
    discount_label: null,
    payment_status: "not_required",
    payment_method_kind: null,
    paid_at: null,
    print_status: "not_required",
    print_status_updated_at: null,
    created_at: new Date(0).toISOString(),
    ready_at: null,
    completed_at: null,
    updated_at: new Date(0).toISOString(),
    idempotency_key: null,
    priority_bumped_at: null,
    source: "qr",
    auto_completed: false,
    ...overrides,
  };
}

function renderCard(theme?: "clean" | "ticket" | "receipt") {
  return render(<OrderCard order={makeOrder()} theme={theme} />, {
    wrapper: TooltipProvider,
  });
}

describe("OrderCard themes", () => {
  it.each(["clean", "ticket", "receipt"] as const)(
    "marks the card root with the %s theme",
    (theme) => {
      const { container } = renderCard(theme);
      expect(container.firstElementChild).toHaveAttribute(
        "data-card-theme",
        theme,
      );
    },
  );

  it("defaults to the clean theme", () => {
    const { container } = renderCard();
    expect(container.firstElementChild).toHaveAttribute(
      "data-card-theme",
      "clean",
    );
  });

  it("keeps the same top and bottom parts and the one button in every theme", () => {
    for (const theme of ["clean", "ticket", "receipt"] as const) {
      const { container, unmount } = renderCard(theme);
      expect(container.querySelector("[data-card-part='top']")).not.toBeNull();
      expect(
        container.querySelector("[data-card-part='bottom']"),
      ).not.toBeNull();
      expect(
        screen.getByRole("button", { name: "Mark ready" }),
      ).toBeInTheDocument();
      unmount();
    }
  });

  it("reads like a till slip in the receipt theme", () => {
    renderCard("receipt");
    expect(screen.getByText("2 x Kopi O")).toBeInTheDocument();
    expect(screen.getByText("+ Less sweet")).toBeInTheDocument();
  });

  it("keeps the quantity column in the clean and ticket themes", () => {
    renderCard("ticket");
    expect(screen.queryByText("2 x Kopi O")).toBeNull();
    expect(screen.getByText("Kopi O")).toBeInTheDocument();
  });
});
