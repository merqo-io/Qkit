// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { OrderCard } from "./order-card";
import { buildOptionCodes } from "@/lib/ticket";
import { TooltipProvider } from "@merqo/ui/primitives";

import { formatDateTime, formatTime } from "@merqo/ui";
import type { BoardOrder } from "@/lib/types";

// The card delegates mutations to server actions (order-*-actions.ts). We mock
// those and assert the card calls the right one with the order id; the patch
// content is the server action's job (covered in order-actions.test.ts).
const {
  advanceOrder,
  cancelOrder,
  markOrderNoShow,
  bumpOrder,
  revertOrderAdvance,
  restoreAutoCompleted,
} = vi.hoisted(() => ({
  advanceOrder: vi.fn(),
  cancelOrder: vi.fn(),
  markOrderNoShow: vi.fn(),
  bumpOrder: vi.fn(),
  revertOrderAdvance: vi.fn(),
  restoreAutoCompleted: vi.fn(),
}));

vi.mock("@/app/dashboard/order-advance-actions", () => ({
  advanceOrder,
  revertOrderAdvance,
  restoreAutoCompleted,
}));
vi.mock("@/app/dashboard/order-cancel-actions", () => ({
  cancelOrder,
  markOrderNoShow,
  bumpOrder,
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

function makeOrder(overrides: Partial<BoardOrder> = {}): BoardOrder {
  return {
    id: "o1",
    booth_id: "b1",
    order_number: "0007",
    customer_name: "Ada",
    items: [{ menuItemId: "m1", name: "Kopi", price_cents: 350, quantity: 2 }],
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

beforeEach(() => {
  vi.mocked(toast.error).mockReset();
  vi.mocked(toast.success).mockReset();
  advanceOrder.mockReset();
  cancelOrder.mockReset();
  markOrderNoShow.mockReset();
  bumpOrder.mockReset();
  revertOrderAdvance.mockReset();
  restoreAutoCompleted.mockReset();
  advanceOrder.mockResolvedValue({ success: true, status: "ready" });
  cancelOrder.mockResolvedValue({ success: true });
  markOrderNoShow.mockResolvedValue({ success: true });
  bumpOrder.mockResolvedValue({ success: true });
  revertOrderAdvance.mockResolvedValue({ success: true, status: "preparing" });
  restoreAutoCompleted.mockResolvedValue({ success: true, status: "ready" });
});

// The order number's trailing digit is emphasized in its own <span> (see
// splitTrailingDigit), so its container's text is split across elements —
// getByText's plain-string form can't match that; TRL's own recommended fix
// is a function matcher against the element's full textContent. Scoped to
// `p` so the (identical-text) wrapping <div> around it isn't also a match.
function byOrderNumber(number: string) {
  return (_content: string, element: Element | null) =>
    element?.textContent === number;
}
const ORDER_NUMBER_OPTS = { selector: "h3" };

// Bump and cancel live behind the ticket's "more" menu, so the ticket itself
// carries one button. Opens it and hands back the query for one of its items.
async function openMore(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /more actions/i }));
}
const moreButton = () =>
  screen.queryByRole("button", { name: /more actions/i });
const menuItem = (name: RegExp) => screen.queryByRole("menuitem", { name });

describe("OrderCard", () => {
  it("renders order number, customer and items, and no prices on the live board", () => {
    render(<OrderCard order={makeOrder()} />, { wrapper: TooltipProvider });
    expect(
      screen.getByText(byOrderNumber("#0007"), ORDER_NUMBER_OPTS),
    ).toBeInTheDocument();
    expect(screen.getByText("Ada")).toBeInTheDocument();
    expect(screen.getByText(/Kopi/)).toBeInTheDocument();
    // Whoever is making the order needs the number, the name and the drinks.
    // What it cost is the history list's business.
    expect(screen.queryByText("S$7.00")).not.toBeInTheDocument();
  });

  it("shows each line's price and the total in the history view", () => {
    render(<OrderCard order={makeOrder()} showDate />, {
      wrapper: TooltipProvider,
    });
    // Line total (350×2) and order total both read S$7.00.
    expect(screen.getAllByText("S$7.00")).toHaveLength(2);
  });

  it("shows displayNumber instead of the real order_number when supplied", () => {
    render(<OrderCard order={makeOrder()} displayNumber="3" />, {
      wrapper: TooltipProvider,
    });
    expect(
      screen.getByText(byOrderNumber("#3"), ORDER_NUMBER_OPTS),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(byOrderNumber("#0007"), ORDER_NUMBER_OPTS),
    ).not.toBeInTheDocument();
  });

  it("carries no timestamp on the live board, a date and time when showDate is set", () => {
    const order = makeOrder();
    const { rerender } = render(<OrderCard order={order} />, {
      wrapper: TooltipProvider,
    });
    // On the board the waiting time in the header is the only clock that
    // matters; the wall-clock time an order came in is history's concern.
    expect(
      screen.queryByText(formatTime(order.created_at)),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(formatDateTime(order.created_at)),
    ).not.toBeInTheDocument();

    rerender(
      <TooltipProvider>
        <OrderCard order={order} showDate />
      </TooltipProvider>,
    );
    expect(
      screen.getByText(formatDateTime(order.created_at)),
    ).toBeInTheDocument();
  });

  it("shows Free (not S$0.00) for an unpriced item in an otherwise-priced order", () => {
    render(
      <OrderCard
        order={makeOrder({
          items: [
            { menuItemId: "m1", name: "Kopi", price_cents: 350, quantity: 1 },
            { menuItemId: "m2", name: "Extra sauce", quantity: 1 },
          ],
          total_cents: 350,
        })}
        showDate
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByText("Free")).toBeInTheDocument();
    expect(screen.queryByText("S$0.00")).not.toBeInTheDocument();
  });

  it("shows the discount code and amount under the items", () => {
    render(
      <OrderCard
        order={makeOrder({
          total_cents: 630,
          discount_code: "TEST10",
          discount_cents: 70,
        })}
        showDate
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByText("TEST10")).toBeInTheDocument();
    expect(screen.getByText("-S$0.70")).toBeInTheDocument();
  });

  it("shows the discount label instead of the code when the order has one", () => {
    render(
      <OrderCard
        order={makeOrder({
          total_cents: 100,
          discount_code: "FREELATTE",
          discount_cents: 550,
          discount_label: "Free: Latte",
        })}
        showDate
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByText("Free: Latte")).toBeInTheDocument();
    expect(screen.queryByText("FREELATTE")).not.toBeInTheDocument();
    expect(screen.getByText("-S$5.50")).toBeInTheDocument();
  });

  it("keeps the discount label but hides the amount when prices are off", () => {
    render(
      <OrderCard
        order={makeOrder({
          total_cents: 100,
          discount_code: "FREELATTE",
          discount_cents: 550,
          discount_label: "Free: Latte",
        })}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByText("Free: Latte")).toBeInTheDocument();
    expect(screen.queryByText("-S$5.50")).not.toBeInTheDocument();
  });

  it("shows every customisation with nothing to open", () => {
    render(
      <OrderCard
        order={makeOrder({
          items: [
            {
              menuItemId: "m1",
              name: "Iced Latte",
              price_cents: 650,
              quantity: 1,
              options: [
                { group: "Size", choice: "Large" },
                { group: "Milk", choice: "Oat" },
                { group: "Sweetness", choice: "25 percent" },
              ],
            },
          ],
          total_cents: 650,
        })}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByText("Large")).toBeInTheDocument();
    expect(screen.getByText("Oat")).toBeInTheDocument();
    expect(screen.getByText("25 percent")).toBeInTheDocument();
    // A tap per order to read the drink was the thing vendors could not
    // afford mid-service, so there is no expand control at all.
    expect(
      screen.queryByRole("button", { name: /options/i }),
    ).not.toBeInTheDocument();
  });

  it("prints the vendor's short code for a choice that has one", () => {
    render(
      <OrderCard
        order={makeOrder({
          items: [
            {
              menuItemId: "m1",
              name: "Kopi",
              quantity: 1,
              options: [
                { group: "Sugar", choice: "Less sugar" },
                { group: "Temp", choice: "Hot" },
              ],
            },
          ],
        })}
        optionCodes={buildOptionCodes([
          {
            id: "m1",
            option_groups: [
              {
                label: "Sugar",
                choices: [{ label: "Less sugar", code: "LS" }],
              },
              { label: "Temp", choices: [{ label: "Hot" }] },
            ],
          },
        ])}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByText("LS")).toBeInTheDocument();
    expect(screen.queryByText("Less sugar")).not.toBeInTheDocument();
    // No code set for this one, so it prints in full rather than as a guess.
    expect(screen.getByText("Hot")).toBeInTheDocument();
  });

  it("advances preparing -> ready instantly, showing Undo rather than a confirm gate", async () => {
    const user = userEvent.setup();
    advanceOrder.mockResolvedValue({ success: true, status: "ready" });
    render(<OrderCard order={makeOrder({ status: "preparing" })} />, {
      wrapper: TooltipProvider,
    });

    await user.click(screen.getByRole("button", { name: "Mark Ready" }));

    // No confirmation dialog — the tap already happened. Recovery is Undo.
    expect(advanceOrder).toHaveBeenCalledWith("o1", "preparing");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /undo/i })).toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("button", { name: "Mark Picked Up" }),
    ).not.toBeInTheDocument();
  });

  it("toasts with a retry when the advance never reaches the server, and keeps the real status", async () => {
    const user = userEvent.setup();
    advanceOrder.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<OrderCard order={makeOrder({ status: "preparing" })} />, {
      wrapper: TooltipProvider,
    });

    await user.click(screen.getByRole("button", { name: "Mark Ready" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    const [message, options] = vi.mocked(toast.error).mock.calls[0];
    expect(message).toMatch(/connection/i);
    expect(
      screen.getByRole("button", { name: "Mark Ready" }),
    ).toBeInTheDocument();

    advanceOrder.mockResolvedValueOnce({ success: true, status: "ready" });
    (options?.action as unknown as { onClick: () => void }).onClick();
    await waitFor(() => expect(advanceOrder).toHaveBeenCalledTimes(2));
  });

  it("ignores a second Retry tap while the first retry is still running", async () => {
    const user = userEvent.setup();
    advanceOrder.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<OrderCard order={makeOrder({ status: "preparing" })} />, {
      wrapper: TooltipProvider,
    });
    await user.click(screen.getByRole("button", { name: "Mark Ready" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    const retry = (
      vi.mocked(toast.error).mock.calls[0][1]?.action as unknown as {
        onClick: () => void;
      }
    ).onClick;

    let release: (v: { success: true; status: "ready" }) => void = () => {};
    advanceOrder.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    retry();
    retry();
    expect(advanceOrder).toHaveBeenCalledTimes(2);
    release({ success: true, status: "ready" });
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Mark Ready" }),
      ).not.toBeInTheDocument(),
    );
    expect(advanceOrder).toHaveBeenCalledTimes(2);
  });

  it("shows a plain error toast, with no Retry, for a non-network failure", async () => {
    const user = userEvent.setup();
    advanceOrder.mockRejectedValueOnce(new Error("boom"));
    render(<OrderCard order={makeOrder({ status: "preparing" })} />, {
      wrapper: TooltipProvider,
    });
    await user.click(screen.getByRole("button", { name: "Mark Ready" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(vi.mocked(toast.error).mock.calls[0][1]).toBeUndefined();
    expect(
      screen.getByRole("button", { name: "Mark Ready" }),
    ).toBeInTheDocument();
  });

  it("undoes an advance back to the previous status", async () => {
    const user = userEvent.setup();
    advanceOrder.mockResolvedValue({ success: true, status: "ready" });
    render(<OrderCard order={makeOrder({ status: "preparing" })} />, {
      wrapper: TooltipProvider,
    });

    await user.click(screen.getByRole("button", { name: "Mark Ready" }));
    await user.click(await screen.findByRole("button", { name: /undo/i }));

    expect(revertOrderAdvance).toHaveBeenCalledWith(
      "o1",
      "preparing",
      "ready",
      "not_required",
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Mark Ready" }),
      ).toBeInTheDocument(),
    );
  });

  it("reveals the next advance label once the undo window elapses", async () => {
    const user = userEvent.setup();
    advanceOrder.mockResolvedValue({ success: true, status: "ready" });
    render(<OrderCard order={makeOrder({ status: "preparing" })} />, {
      wrapper: TooltipProvider,
    });

    await user.click(screen.getByRole("button", { name: "Mark Ready" }));
    await screen.findByRole("button", { name: /undo/i });

    // Real-time wait past UNDO_MS (4s) — deliberately not faked: mixing fake
    // timers with userEvent's own internal delays and RTL's polling wait is
    // fragile enough to cost more confidence than it saves for one test.
    await waitFor(
      () =>
        expect(
          screen.getByRole("button", { name: "Mark Picked Up" }),
        ).toBeInTheDocument(),
      { timeout: 5000 },
    );
  }, 6000);

  it("advances ready -> completed via the action", async () => {
    const user = userEvent.setup();
    advanceOrder.mockResolvedValue({ success: true, status: "completed" });
    render(<OrderCard order={makeOrder({ status: "ready" })} />, {
      wrapper: TooltipProvider,
    });

    await user.click(screen.getByRole("button", { name: "Mark Picked Up" }));

    expect(advanceOrder).toHaveBeenCalledWith("o1", "ready");
  });

  it("shows an auto-clear drain bar on Mark Picked Up when ready and auto-clear is on", () => {
    const { container } = render(
      <OrderCard
        order={makeOrder({
          status: "ready",
          ready_at: new Date(Date.now() - 60_000).toISOString(), // 1 min ago
        })}
        readyAutoClearMs={5 * 60_000} // 5 min
      />,
      { wrapper: TooltipProvider },
    );

    const bar = container.querySelector(".autoclear-bar");
    expect(bar).toBeInTheDocument();
    // ~4 min left (5 min window minus the 1 min already elapsed).
    const duration = parseInt((bar as HTMLElement).style.animationDuration, 10);
    expect(duration).toBeGreaterThan(3 * 60_000);
    expect(duration).toBeLessThanOrEqual(4 * 60_000);
  });

  it("hides the auto-clear drain bar when auto-clear is off", () => {
    const { container } = render(
      <OrderCard
        order={makeOrder({
          status: "ready",
          ready_at: new Date().toISOString(),
        })}
        readyAutoClearMs={null}
      />,
      { wrapper: TooltipProvider },
    );

    expect(container.querySelector(".autoclear-bar")).not.toBeInTheDocument();
  });

  it("hides the auto-clear drain bar once the window has already elapsed", () => {
    const { container } = render(
      <OrderCard
        order={makeOrder({
          status: "ready",
          ready_at: new Date(Date.now() - 10 * 60_000).toISOString(), // 10 min ago
        })}
        readyAutoClearMs={5 * 60_000} // 5 min window, long past due
      />,
      { wrapper: TooltipProvider },
    );

    expect(container.querySelector(".autoclear-bar")).not.toBeInTheDocument();
  });

  it("hides the auto-clear drain bar for a non-ready status", () => {
    const { container } = render(
      <OrderCard
        order={makeOrder({ status: "preparing" })}
        readyAutoClearMs={5 * 60_000}
      />,
      { wrapper: TooltipProvider },
    );

    expect(container.querySelector(".autoclear-bar")).not.toBeInTheDocument();
  });

  it("does not flash a Paid badge when completing an order that never required payment", async () => {
    const user = userEvent.setup();
    advanceOrder.mockResolvedValue({ success: true, status: "completed" });
    render(
      <OrderCard
        order={makeOrder({ status: "ready", payment_status: "not_required" })}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(screen.getByRole("button", { name: "Mark Picked Up" }));

    expect(screen.queryByText(/^Paid$/i)).not.toBeInTheDocument();
  });

  it("marks a ready order not collected after a confirm step", async () => {
    const user = userEvent.setup();
    render(
      <OrderCard
        order={makeOrder({ status: "ready", payment_status: "not_required" })}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(screen.getByRole("button", { name: "Not collected" }));
    expect(markOrderNoShow).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", { name: "Mark not collected" }),
    );

    expect(markOrderNoShow).toHaveBeenCalledWith("o1");
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Marked as not collected"),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
  });

  it("toasts the server error when not collected is refused", async () => {
    const user = userEvent.setup();
    markOrderNoShow.mockResolvedValue({ success: false, error: "Nope" });
    render(
      <OrderCard
        order={makeOrder({ status: "ready", payment_status: "not_required" })}
      />,
      { wrapper: TooltipProvider },
    );

    await user.click(screen.getByRole("button", { name: "Not collected" }));
    await user.click(
      screen.getByRole("button", { name: "Mark not collected" }),
    );

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Nope"));
    expect(toast.error).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each(["confirmed", "claimed", "pending"] as const)(
    "hides Not collected when payment is %s",
    (payment_status) => {
      render(
        <OrderCard order={makeOrder({ status: "ready", payment_status })} />,
        {
          wrapper: TooltipProvider,
        },
      );
      expect(
        screen.queryByRole("button", { name: "Not collected" }),
      ).not.toBeInTheDocument();
    },
  );

  it("hides Not collected on a preparing order", () => {
    render(<OrderCard order={makeOrder({ status: "preparing" })} />, {
      wrapper: TooltipProvider,
    });
    expect(
      screen.queryByRole("button", { name: "Not collected" }),
    ).not.toBeInTheDocument();
  });

  it("cancels via the confirm dialog", async () => {
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder({ status: "preparing" })} />, {
      wrapper: TooltipProvider,
    });

    await openMore(user);
    await user.click(screen.getByRole("menuitem", { name: /cancel order/i }));
    // Dialog action (distinct from the menu item / "Keep order").
    await user.click(screen.getByRole("button", { name: "Cancel order" }));

    expect(cancelOrder).toHaveBeenCalledWith("o1");
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Mark Ready" }),
      ).not.toBeInTheDocument(),
    );
    // The shared dialog closes only after the action settles; leaving it open
    // would keep Radix's body pointer-events lock into the next test.
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(document.body.style.pointerEvents).not.toBe("none");
  });

  it("keeps the cancel dialog open with an inline error when cancelling fails", async () => {
    const user = userEvent.setup();
    cancelOrder.mockRejectedValue(new Error("Failed to fetch"));
    render(<OrderCard order={makeOrder({ status: "preparing" })} />, {
      wrapper: TooltipProvider,
    });

    await openMore(user);
    await user.click(screen.getByRole("menuitem", { name: /cancel order/i }));
    await user.click(screen.getByRole("button", { name: "Cancel order" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not cancel the order. Try again.");
    expect(alert).not.toHaveTextContent("Failed to fetch");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Mark Ready", hidden: true }),
    ).toBeInTheDocument();
  });

  it("shows no action buttons for a completed order", () => {
    render(<OrderCard order={makeOrder({ status: "completed" })} />, {
      wrapper: TooltipProvider,
    });
    expect(
      screen.queryByRole("button", { name: /Mark/ }),
    ).not.toBeInTheDocument();
    expect(moreButton()).not.toBeInTheDocument();
  });

  it("renders the booth banner when a name is given", () => {
    render(<OrderCard order={makeOrder()} boothName="Kopi Cart" />, {
      wrapper: TooltipProvider,
    });
    expect(screen.getByText("Kopi Cart")).toBeInTheDocument();
  });

  it("marks a walk-up beside the name, since there is no phone to notify", () => {
    render(<OrderCard order={makeOrder({ source: "walkup" })} />, {
      wrapper: TooltipProvider,
    });
    expect(screen.getByText(/walk-up/i)).toBeInTheDocument();
  });

  it("does not print walk-up twice for a walk-up order with no name given", () => {
    render(
      <OrderCard
        order={makeOrder({ source: "walkup", customer_name: "Walk-up" })}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getAllByText(/walk-up/i)).toHaveLength(1);
    expect(screen.queryByText(/· walk-up/)).not.toBeInTheDocument();
  });

  it("shows no origin note for a QR order", () => {
    render(<OrderCard order={makeOrder({ source: "qr" })} />, {
      wrapper: TooltipProvider,
    });
    expect(screen.queryByText(/walk-up/i)).not.toBeInTheDocument();
  });
});

describe("OrderCard more menu", () => {
  it("scrolls inside the viewport instead of running off a short screen", async () => {
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder({ status: "preparing" })} />, {
      wrapper: TooltipProvider,
    });
    await openMore(user);
    const menu = screen.getByRole("menu");
    expect(menu).toHaveClass("overflow-y-auto");
    expect(menu.className).toContain(
      "max-h-(--radix-dropdown-menu-content-available-height)",
    );
  });
});

describe("OrderCard — batch select", () => {
  it("renders no selection checkbox when not selectable", () => {
    render(<OrderCard order={makeOrder({ status: "preparing" })} />, {
      wrapper: TooltipProvider,
    });
    expect(
      screen.queryByRole("checkbox", { name: /select order #0007/i }),
    ).not.toBeInTheDocument();
  });

  it("renders a checked/unchecked selection checkbox and calls onToggleSelect", async () => {
    const user = userEvent.setup();
    const onToggleSelect = vi.fn();
    render(
      <OrderCard
        order={makeOrder({ status: "preparing" })}
        selectable
        selected={false}
        onToggleSelect={onToggleSelect}
      />,
      { wrapper: TooltipProvider },
    );
    const checkbox = screen.getByRole("checkbox", {
      name: /select order #0007/i,
    });
    expect(checkbox).not.toBeChecked();
    await user.click(checkbox);
    expect(onToggleSelect).toHaveBeenCalledWith("o1");
  });

  it("reflects a selected order as checked", () => {
    render(
      <OrderCard
        order={makeOrder({ status: "preparing" })}
        selectable
        selected
        onToggleSelect={vi.fn()}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByRole("checkbox", { name: /select order #0007/i }),
    ).toBeChecked();
  });
});

describe("OrderCard payment", () => {
  it("flags a payment that has not been made yet", () => {
    render(
      <OrderCard
        order={makeOrder({ status: "preparing", payment_status: "pending" })}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByText("Not paid yet")).toBeInTheDocument();
  });

  it("shows only the most urgent thing when several apply", () => {
    render(
      <OrderCard
        order={makeOrder({
          status: "preparing",
          payment_status: "claimed",
          print_status: "failed",
        })}
        overtaken
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByText("Says paid. Check the payment"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Label did not print")).not.toBeInTheDocument();
    expect(
      screen.queryByText("A later order is already out"),
    ).not.toBeInTheDocument();
  });

  it("offers no cancel for a paid (confirmed) live order", async () => {
    const user = userEvent.setup();
    render(
      <OrderCard
        order={makeOrder({ status: "preparing", payment_status: "confirmed" })}
      />,
      { wrapper: TooltipProvider },
    );
    // No refund rail — a paid order shows no cancel affordance, but stays live.
    expect(
      screen.getByRole("button", { name: "Mark Ready" }),
    ).toBeInTheDocument();
    await openMore(user);
    expect(menuItem(/cancel order/i)).not.toBeInTheDocument();
    expect(menuItem(/bump to front/i)).toBeInTheDocument();
  });

  it("still offers cancel for a non-paid live order", async () => {
    const user = userEvent.setup();
    render(
      <OrderCard
        order={makeOrder({ status: "preparing", payment_status: "pending" })}
      />,
      { wrapper: TooltipProvider },
    );
    await openMore(user);
    expect(menuItem(/cancel order/i)).toBeInTheDocument();
  });

  it("keeps bump in the more menu, off the face of a live, non-bumped ticket", async () => {
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder({ priority_bumped_at: null })} />, {
      wrapper: TooltipProvider,
    });
    expect(menuItem(/bump to front/i)).not.toBeInTheDocument();
    await openMore(user);
    expect(menuItem(/bump to front/i)).toBeInTheDocument();
  });

  it("bumps from the menu with no confirm dialog and marks the ticket as bumped", async () => {
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder({ priority_bumped_at: null })} />, {
      wrapper: TooltipProvider,
    });
    await openMore(user);
    await user.click(screen.getByRole("menuitem", { name: /bump to front/i }));
    expect(bumpOrder).toHaveBeenCalledWith("o1");
    await waitFor(() =>
      expect(
        screen.getByLabelText(/manually bumped to the front/i),
      ).toBeInTheDocument(),
    );
    // Once bumped there is nothing left to bump: the menu offers cancel only.
    await openMore(user);
    expect(menuItem(/bump to front/i)).not.toBeInTheDocument();
  });

  it("shows the bumped icon and no bump trigger for an order already bumped", () => {
    render(
      <OrderCard
        order={makeOrder({ priority_bumped_at: new Date(0).toISOString() })}
      />,
    );
    expect(
      screen.queryByRole("button", { name: /Bump order #0007 to front/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByLabelText(/manually bumped to the front/i),
    ).toBeInTheDocument();
  });

  it("shows no bump trigger or bumped icon for a closed order", () => {
    render(
      <OrderCard
        order={makeOrder({ status: "completed", priority_bumped_at: null })}
      />,
    );
    expect(
      screen.queryByRole("button", { name: /Bump order #0007 to front/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(/manually bumped to the front/i),
    ).not.toBeInTheDocument();
  });
});

describe("OrderCard payment review", () => {
  const link = () => screen.getByRole("link", { name: /review payment/i });

  it("links a pending order awaiting payment to paykit's confirm screen, with the board as the way back", () => {
    render(
      <OrderCard
        order={makeOrder({
          id: "order-1",
          status: "pending",
          payment_status: "claimed",
        })}
      />,
      { wrapper: TooltipProvider },
    );
    const url = new URL(link().getAttribute("href") ?? "");
    expect(url.pathname).toBe("/dashboard/confirm");
    expect(url.searchParams.get("kit")).toBe("qkit");
    expect(url.searchParams.get("order_ref")).toBe("order-1");
    expect(url.searchParams.get("return_to")).toBe(window.location.href);
    expect(
      screen.queryByRole("button", { name: /mark paid|accept|decline/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /start now/i }),
    ).not.toBeInTheDocument();
  });

  it("links an unpaid walk-up order too", () => {
    render(
      <OrderCard
        order={makeOrder({
          status: "pending",
          payment_status: "pending",
          source: "walkup",
        })}
      />,
      { wrapper: TooltipProvider },
    );
    expect(link()).toBeInTheDocument();
  });

  it.each(["pending", "claimed"] as const)(
    "keeps a completed %s payment reviewable",
    (paymentStatus) => {
      render(
        <OrderCard
          order={makeOrder({
            status: "completed",
            payment_status: paymentStatus,
          })}
        />,
        { wrapper: TooltipProvider },
      );
      expect(link()).toBeInTheDocument();
    },
  );

  it("prints what is owed on the link", () => {
    render(
      <OrderCard
        order={makeOrder({ status: "preparing", payment_status: "claimed" })}
      />,
      { wrapper: TooltipProvider },
    );
    expect(link()).toHaveTextContent(/S\$7\.00/);
  });

  it.each(["confirmed", "not_required"] as const)(
    "shows no link once payment is %s",
    (paymentStatus) => {
      render(
        <OrderCard order={makeOrder({ payment_status: paymentStatus })} />,
        {
          wrapper: TooltipProvider,
        },
      );
      expect(
        screen.queryByRole("link", { name: /review payment/i }),
      ).not.toBeInTheDocument();
    },
  );

  it.each([
    ["confirmed", "Paid"],
    ["claimed", "Payment claimed"],
    ["pending", "Awaiting payment"],
  ] as const)("badges a %s payment as %s", (paymentStatus, label) => {
    render(<OrderCard order={makeOrder({ payment_status: paymentStatus })} />, {
      wrapper: TooltipProvider,
    });
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("shows no link on a cancelled order", () => {
    render(
      <OrderCard
        order={makeOrder({ status: "cancelled", payment_status: "claimed" })}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.queryByRole("link", { name: /review payment/i }),
    ).not.toBeInTheDocument();
  });

  it("lets the vendor start an arrived non-payment order", async () => {
    const user = userEvent.setup();
    advanceOrder.mockResolvedValueOnce({ success: true, status: "preparing" });
    render(
      <OrderCard
        order={makeOrder({
          status: "confirmed",
          payment_status: "not_required",
        })}
      />,
      { wrapper: TooltipProvider },
    );
    await user.click(screen.getByRole("button", { name: /start now/i }));
    expect(advanceOrder).toHaveBeenCalledWith("o1", "confirmed");
  });

  it("shows the plain Start now button once no payment is needed", () => {
    render(
      <OrderCard
        order={makeOrder({ status: "pending", payment_status: "not_required" })}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByRole("button", { name: /start now/i }),
    ).toBeInTheDocument();
  });
});

describe("OrderCard print status", () => {
  it("says the label did not print when print_status is failed", () => {
    render(<OrderCard order={makeOrder({ print_status: "failed" })} />, {
      wrapper: TooltipProvider,
    });
    expect(screen.getByText("Label did not print")).toBeInTheDocument();
  });

  it("shows no print-status UI when print_status is not_required", () => {
    render(<OrderCard order={makeOrder({ print_status: "not_required" })} />, {
      wrapper: TooltipProvider,
    });
    expect(screen.queryByText(/did not print/i)).not.toBeInTheDocument();
  });

  it("warns when a label has been queued for 3 minutes", async () => {
    render(
      <OrderCard
        order={makeOrder({
          print_status: "queued",
          print_status_updated_at: new Date(
            Date.now() - 3 * 60_000,
          ).toISOString(),
        })}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      await screen.findByText("Label not printed yet"),
    ).toBeInTheDocument();
  });

  it.each(["queued", "sent", "printed"] as const)(
    "shows no print-status UI when print_status is %s",
    (print_status) => {
      render(<OrderCard order={makeOrder({ print_status })} />, {
        wrapper: TooltipProvider,
      });
      expect(screen.queryByText(/did not print/i)).not.toBeInTheDocument();
    },
  );
});

describe("OrderCard status placement", () => {
  it("puts a pending order's status badge in the bottom strip, not the header", () => {
    render(<OrderCard order={makeOrder({ status: "pending" })} />, {
      wrapper: TooltipProvider,
    });
    const badge = screen.getByText("Waiting for you");
    const age = screen.getByTitle("Time since the order arrived");
    expect(age.parentElement).toContainElement(badge);
    expect(screen.getByRole("heading", { level: 3 })).not.toContainElement(
      badge,
    );
  });

  it("keeps the badge on one line, so an Incoming ticket is no taller than an Accepted one", () => {
    render(<OrderCard order={makeOrder({ status: "pending" })} />, {
      wrapper: TooltipProvider,
    });
    expect(screen.getByText("Waiting for you").parentElement).toHaveClass(
      "shrink-0",
      "whitespace-nowrap",
    );
  });

  it("gives the footer a fixed height, so the pill cannot make an Incoming ticket taller", () => {
    render(<OrderCard order={makeOrder({ status: "pending" })} />, {
      wrapper: TooltipProvider,
    });
    const footer = screen.getByTitle("Time since the order arrived")
      .parentElement as HTMLElement;
    expect(footer).toHaveClass("h-10");
    expect(footer).not.toHaveClass("min-h-10");
    expect(footer.className).not.toMatch(/(^|\s)py-/);
  });

  it("says nothing for a preparing order", () => {
    render(<OrderCard order={makeOrder()} />, { wrapper: TooltipProvider });
    expect(screen.queryByText("Preparing")).not.toBeInTheDocument();
  });
});

describe("OrderCard more menu icons", () => {
  it("gives Cancel order an icon like Bump to front", async () => {
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder()} />, { wrapper: TooltipProvider });
    await openMore(user);
    expect(menuItem(/cancel order/i)?.querySelector("svg")).toBeInTheDocument();
    expect(
      menuItem(/bump to front/i)?.querySelector("svg"),
    ).toBeInTheDocument();
  });

  it("colours Cancel order, icon included, as destructive", async () => {
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder()} />, { wrapper: TooltipProvider });
    await openMore(user);
    expect(menuItem(/cancel order/i)).toHaveAttribute(
      "data-variant",
      "destructive",
    );
    expect(menuItem(/bump to front/i)).toHaveAttribute(
      "data-variant",
      "default",
    );
  });

  it("does not bump when the number is tapped: bumping is in the menu only", async () => {
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder()} />, { wrapper: TooltipProvider });
    await user.click(screen.getByRole("heading", { level: 3 }));
    expect(bumpOrder).not.toHaveBeenCalled();
  });
});

describe("OrderCard — pending arrival aging", () => {
  it("never shows the aging/overdue wash or footer colour for a pending order, however old", () => {
    const { container } = render(
      <OrderCard
        order={makeOrder({
          status: "pending",
          created_at: new Date(Date.now() - 60 * 60_000).toISOString(),
        })}
      />,
      { wrapper: TooltipProvider },
    );
    // Pre-arrival: nothing is cooking/waiting yet, so the ticket-aging clock's
    // premise doesn't apply even though created_at is an hour old.
    expect(
      container.querySelector(
        ".ticket-aging,.ticket-overdue,.ticket-paid-claimed",
      ),
    ).toBeNull();
    const clock = screen.getByTitle("Time since the order arrived");
    expect(clock).toHaveAttribute("aria-label", "60 minutes since arrival");
    expect(clock.className).not.toMatch(
      /text-status-aging|text-status-cancelled/,
    );
    expect(clock).not.toHaveTextContent(/late/i);
  });

  it("names a late ticket in words, not only by its colour", () => {
    render(
      <OrderCard
        order={makeOrder({
          status: "preparing",
          created_at: new Date(Date.now() - 60 * 60_000).toISOString(),
        })}
      />,
      { wrapper: TooltipProvider },
    );
    const clock = screen.getByTitle("Time since the order arrived");
    expect(clock.className).toMatch(/text-status-cancelled/);
    expect(clock).toHaveTextContent(/late/i);
  });
});

describe("OrderCard — restore auto-completed", () => {
  it("shows Restore to ready only for a sweep-completed order", () => {
    render(
      <TooltipProvider>
        <OrderCard
          order={makeOrder({ status: "completed", auto_completed: true })}
        />
      </TooltipProvider>,
    );
    expect(
      screen.getByRole("button", { name: /restore to ready/i }),
    ).toBeInTheDocument();
  });

  it("hides the button for a manually completed order", () => {
    render(
      <TooltipProvider>
        <OrderCard
          order={makeOrder({ status: "completed", auto_completed: false })}
        />
      </TooltipProvider>,
    );
    expect(
      screen.queryByRole("button", { name: /restore to ready/i }),
    ).not.toBeInTheDocument();
  });

  it("calls restoreAutoCompleted and updates the badge on success", async () => {
    render(
      <TooltipProvider>
        <OrderCard
          order={makeOrder({ status: "completed", auto_completed: true })}
        />
      </TooltipProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /restore to ready/i }));
    expect(restoreAutoCompleted).toHaveBeenCalledWith("o1");
    await waitFor(() => expect(screen.getByText("Ready")).toBeInTheDocument());
  });

  it("also offers cancel for a sweep-completed order (the sweep can beat a vendor's own cancel tap)", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <OrderCard
          order={makeOrder({ status: "completed", auto_completed: true })}
        />
      </TooltipProvider>,
    );
    await openMore(user);
    expect(menuItem(/cancel order/i)).toBeInTheDocument();
  });

  it("hides Cancel for a sweep-completed order once payment is confirmed", () => {
    render(
      <TooltipProvider>
        <OrderCard
          order={makeOrder({
            status: "completed",
            auto_completed: true,
            payment_status: "confirmed",
          })}
        />
      </TooltipProvider>,
    );
    expect(moreButton()).not.toBeInTheDocument();
  });

  it("cancels a sweep-completed order and shows the Cancelled badge", async () => {
    render(
      <TooltipProvider>
        <OrderCard
          order={makeOrder({ status: "completed", auto_completed: true })}
        />
      </TooltipProvider>,
    );
    const user = userEvent.setup();
    await openMore(user);
    await user.click(screen.getByRole("menuitem", { name: /cancel order/i }));
    await user.click(screen.getByRole("button", { name: /cancel order/i }));
    expect(cancelOrder).toHaveBeenCalledWith("o1");
    await waitFor(() =>
      expect(screen.getByText("Cancelled")).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
  });
});

describe("OrderCard — hydration", () => {
  it("hydrates without a text mismatch when the clock moves between server and client render", async () => {
    const { renderToString } = await import("react-dom/server");
    const { hydrateRoot } = await import("react-dom/client");
    const { act } = await import("react");
    const created = Date.parse("2026-09-22T00:00:00Z");
    const order = makeOrder({ created_at: new Date(created).toISOString() });
    const tree = (
      <TooltipProvider>
        <OrderCard order={order} />
      </TooltipProvider>
    );

    // Server renders at +5 min; the browser hydrates a minute later. Before the
    // fix useNow() seeded Date.now() in render, so the two "Nm" labels differed
    // (React #418, the production dashboard console error).
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(created + 5 * 60_000);
    const container = document.createElement("div");
    container.innerHTML = renderToString(tree);
    document.body.appendChild(container);
    // No clock on the server: the elapsed label waits for the client clock.
    expect(
      container.querySelector('[title="Time since the order arrived"]'),
    ).toBeNull();

    nowSpy.mockReturnValue(created + 6 * 60_000);
    const onRecoverableError = vi.fn();
    const root = hydrateRoot(container, tree, { onRecoverableError });
    await act(async () => {});

    expect(onRecoverableError).not.toHaveBeenCalled();
    // After mount the effect sets the clock and the real elapsed label appears.
    expect(
      container.querySelector('[title="Time since the order arrived"]'),
    ).toHaveAttribute(
      "aria-label",
      expect.stringMatching(/^6 minutes since arrival/),
    );

    act(() => root.unmount());
    container.remove();
    nowSpy.mockRestore();
  });
});

describe("OrderCard waiting time placement", () => {
  it("puts the waiting time in the ticket's bottom strip, after the action button", () => {
    render(<OrderCard order={makeOrder()} />, { wrapper: TooltipProvider });
    const age = screen.getByTitle("Time since the order arrived");
    const action = screen.getByRole("button", { name: /mark ready/i });
    // Document order: the button comes first, the time strip follows it.
    expect(
      action.compareDocumentPosition(age) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("shows no waiting time on a collected order", () => {
    render(<OrderCard order={makeOrder({ status: "completed" })} showDate />, {
      wrapper: TooltipProvider,
    });
    expect(screen.queryByTitle("Time since the order arrived")).toBeNull();
  });

  it.each([
    ["preparing", "Mark Ready"],
    ["ready", "Mark Picked Up"],
  ] as const)(
    "exposes %s actions as named buttons with no unnamed button on the card",
    (status, action) => {
      render(<OrderCard order={makeOrder({ status })} />, {
        wrapper: TooltipProvider,
      });

      expect(screen.getByRole("button", { name: action }).tagName).toBe(
        "BUTTON",
      );
      for (const button of screen.getAllByRole("button")) {
        expect(button).toHaveAccessibleName();
      }
    },
  );
});

describe("OrderCard says-paid styling", () => {
  it("uses the warm primary treatment, not blue", () => {
    render(
      <OrderCard
        order={makeOrder({
          payment_status: "claimed",
          created_at: new Date().toISOString(),
        })}
      />,
      { wrapper: TooltipProvider },
    );
    const line = screen.getByText("Says paid. Check the payment");
    expect(line.className).toMatch(/bg-primary/);
    expect(line.className).not.toMatch(/payment-claimed|blue/);
    expect(line.closest(".ticket-paid-claimed")).not.toBeNull();
  });

  describe("payment treatment on the card", () => {
    const wrap = { wrapper: TooltipProvider };
    const minsAgo = (m: number) =>
      new Date(Date.now() - m * 60_000).toISOString();
    const cardClass = (container: HTMLElement) =>
      container.querySelector(".ticket")?.className ?? "";

    it("gives an open unpaid order the blue border and no wash", () => {
      const { container } = render(
        <OrderCard
          order={makeOrder({
            payment_status: "pending",
            created_at: minsAgo(0),
          })}
        />,
        wrap,
      );
      expect(cardClass(container)).toMatch(/ticket-unpaid/);
      expect(cardClass(container)).not.toMatch(
        /ticket-paid-claimed|border-border/,
      );
    });

    it("keeps the plain card when the vendor turned the border off", () => {
      const { container } = render(
        <OrderCard
          order={makeOrder({
            payment_status: "pending",
            created_at: minsAgo(0),
          })}
          showUnpaidBorder={false}
        />,
        wrap,
      );
      expect(cardClass(container)).toMatch(/border-border/);
      expect(cardClass(container)).not.toMatch(/ticket-unpaid/);
    });

    it("washes a says-paid order blue even with the border setting off", () => {
      const { container } = render(
        <OrderCard
          order={makeOrder({
            payment_status: "claimed",
            created_at: minsAgo(0),
          })}
          showUnpaidBorder={false}
        />,
        wrap,
      );
      expect(cardClass(container)).toMatch(/ticket-paid-claimed/);
    });

    it("lets overdue beat says-paid, says-paid beat aging, aging beat unpaid", () => {
      const overdue = render(
        <OrderCard
          order={makeOrder({
            payment_status: "claimed",
            created_at: minsAgo(30),
          })}
          agingMin={5}
          overdueMin={10}
        />,
        wrap,
      );
      expect(cardClass(overdue.container)).toMatch(/ticket-overdue/);
      overdue.unmount();
      const claimedAging = render(
        <OrderCard
          order={makeOrder({
            payment_status: "claimed",
            created_at: minsAgo(7),
          })}
          agingMin={5}
          overdueMin={10}
        />,
        wrap,
      );
      expect(cardClass(claimedAging.container)).toMatch(/ticket-paid-claimed/);
      claimedAging.unmount();
      const pendingAging = render(
        <OrderCard
          order={makeOrder({
            payment_status: "pending",
            created_at: minsAgo(7),
          })}
          agingMin={5}
          overdueMin={10}
        />,
        wrap,
      );
      expect(cardClass(pendingAging.container)).toMatch(/ticket-aging/);
      expect(cardClass(pendingAging.container)).not.toMatch(/ticket-unpaid/);
    });

    it.each(["confirmed", "not_required"] as const)(
      "leaves a %s order plain",
      (payment_status) => {
        const { container } = render(
          <OrderCard
            order={makeOrder({ payment_status, created_at: minsAgo(0) })}
          />,
          wrap,
        );
        expect(cardClass(container)).toMatch(/border-border/);
      },
    );

    it("never gives a closed order the unpaid border", () => {
      const { container } = render(
        <OrderCard
          order={makeOrder({
            payment_status: "pending",
            status: "completed",
            created_at: minsAgo(0),
          })}
        />,
        wrap,
      );
      expect(cardClass(container)).not.toMatch(/ticket-unpaid/);
    });
  });
});
