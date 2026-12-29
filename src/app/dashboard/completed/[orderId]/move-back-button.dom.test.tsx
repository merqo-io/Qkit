// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OrderDetailView } from "./order-detail-view";
import type {
  OrderDetail,
  OrderDetailRow,
} from "@/lib/vendor-orders/order-detail";

const { revertOrderAdvance, refresh, toastError } = vi.hoisted(() => ({
  revertOrderAdvance: vi.fn(),
  refresh: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("../../order-advance-actions", () => ({ revertOrderAdvance }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

// 00:30 on 11 July in Singapore.
const NOW = new Date("2026-07-10T16:30:00.000Z");

function view(overrides: Partial<OrderDetailRow> = {}) {
  const order = {
    id: "o1",
    order_number: "0042",
    items: [],
    status: "completed",
    total_cents: 900,
    discount_cents: 0,
    payment_status: "claimed",
    print_status: "not_required",
    created_at: "2026-07-10T15:00:00.000Z",
    completed_at: "2026-07-10T16:10:00.000Z",
    source: "qr",
    ...overrides,
  } as OrderDetailRow;
  const detail: OrderDetail = {
    order,
    boothName: "Kopi Cart",
    items: [],
    timeline: [{ key: "placed", status: "placed", at: order.created_at }],
    eventsFailed: false,
  };
  return (
    <OrderDetailView detail={detail} numberLabel="42" printkitUrl={null} />
  );
}

const button = () =>
  screen.queryByRole("button", { name: "Move back to ready" });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  revertOrderAdvance
    .mockReset()
    .mockResolvedValue({ success: true, status: "ready" });
  refresh.mockReset();
  toastError.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Move back to ready", () => {
  it.each([false, true])(
    "shows for an order completed today (auto_completed %s)",
    (auto) => {
      render(view({ auto_completed: auto } as Partial<OrderDetailRow>));
      expect(button()).toBeInTheDocument();
    },
  );

  it.each([
    ["00:30", "2026-07-10T16:30:00.000Z", true],
    ["04:01", "2026-07-10T20:01:00.000Z", false],
  ])(
    "for an order completed at 23:59, viewed at %s SGT, is shown: %s",
    (_time, now, shown) => {
      vi.setSystemTime(new Date(now));
      render(view({ completed_at: "2026-07-10T15:59:00.000Z" }));
      expect(button() !== null).toBe(shown);
    },
  );

  it.each(["pending", "preparing", "ready", "cancelled"] as const)(
    "is absent for a %s order",
    (status) => {
      render(view({ status }));
      expect(button()).not.toBeInTheDocument();
    },
  );

  it("reverts, leaving payment alone, then refreshes the page", async () => {
    render(view());

    await userEvent.click(button()!);

    expect(revertOrderAdvance).toHaveBeenCalledWith(
      "o1",
      "ready",
      "completed",
      "claimed",
    );
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(toastError).not.toHaveBeenCalled();
  });

  it("toasts a refusal and does not refresh", async () => {
    revertOrderAdvance.mockResolvedValue({
      success: false,
      error: "Order changed. Please refresh.",
    });
    render(view());

    await userEvent.click(button()!);

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Order changed. Please refresh."),
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it("toasts when the server cannot be reached", async () => {
    revertOrderAdvance.mockRejectedValue(new TypeError("Failed to fetch"));
    render(view());

    await userEvent.click(button()!);

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Could not reach the server. Check your connection.",
      ),
    );
    expect(button()).toBeEnabled();
  });
});
