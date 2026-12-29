// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { OrderCard } from "./order-card";
import { TicketFooter } from "./order-card-footer";
import { CheckInBoothsProvider } from "./check-in-booths";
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
  reprintLabel,
} = vi.hoisted(() => ({
  advanceOrder: vi.fn(),
  cancelOrder: vi.fn(),
  markOrderNoShow: vi.fn(),
  bumpOrder: vi.fn(),
  revertOrderAdvance: vi.fn(),
  reprintLabel: vi.fn(),
}));

vi.mock("@/app/dashboard/order-advance-actions", () => ({
  advanceOrder,
  revertOrderAdvance,
  reprintLabel,
}));
const { checkInCustomer } = vi.hoisted(() => ({
  checkInCustomer: vi.fn(),
}));
vi.mock("@/app/dashboard/arrival-actions", () => ({ checkInCustomer }));
vi.mock("@/app/dashboard/order-cancel-actions", () => ({
  cancelOrder,
  markOrderNoShow,
  bumpOrder,
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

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
  vi.mocked(toast).mockReset();
  vi.mocked(toast.error).mockReset();
  vi.mocked(toast.success).mockReset();
  advanceOrder.mockReset();
  cancelOrder.mockReset();
  markOrderNoShow.mockReset();
  bumpOrder.mockReset();
  revertOrderAdvance.mockReset();
  checkInCustomer.mockReset();
  reprintLabel.mockReset();
  reprintLabel.mockResolvedValue({ success: true });
  advanceOrder.mockResolvedValue({ success: true, status: "ready" });
  cancelOrder.mockResolvedValue({ success: true });
  markOrderNoShow.mockResolvedValue({ success: true });
  bumpOrder.mockResolvedValue({ success: true });
  revertOrderAdvance.mockResolvedValue({ success: true, status: "preparing" });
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

  it("badges a test order and leaves a real one unbadged", () => {
    const { unmount } = render(
      <OrderCard order={makeOrder({ is_test: true })} />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByText("Test")).toBeInTheDocument();
    unmount();
    render(<OrderCard order={makeOrder()} />, { wrapper: TooltipProvider });
    expect(screen.queryByText("Test")).not.toBeInTheDocument();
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
});

describe("OrderCard — completing", () => {
  const completed = { success: true, status: "completed" };
  const ready = () =>
    makeOrder({ status: "ready", payment_status: "confirmed" });

  async function complete(onOwnAction = vi.fn()) {
    advanceOrder.mockResolvedValue(completed);
    const view = render(
      <OrderCard order={ready()} onOwnAction={onOwnAction} />,
      { wrapper: TooltipProvider },
    );
    await userEvent.click(screen.getByRole("button", { name: "Complete" }));
    await waitFor(() => expect(toast).toHaveBeenCalledOnce());
    return { ...view, onOwnAction };
  }

  function undo() {
    const [message, options] = vi.mocked(toast).mock.calls[0];
    expect(message).toBe("Completed 1 order");
    const { action } = options as {
      action: { label: string; onClick: () => Promise<void> };
    };
    expect(action.label).toBe("Undo");
    return action.onClick();
  }

  it("offers an Undo that still works once the ticket is gone", async () => {
    const { unmount, onOwnAction } = await complete();
    expect(onOwnAction).toHaveBeenCalledTimes(1);
    unmount();

    await undo();

    expect(revertOrderAdvance).toHaveBeenCalledWith(
      "o1",
      "ready",
      "completed",
      "confirmed",
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Put 1 order back"),
    );
    expect(onOwnAction).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["refused", () => Promise.resolve({ success: false, error: "Nope" })],
    ["rejected", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("says so when the Undo is %s", async (_name, result) => {
    revertOrderAdvance.mockImplementation(result);
    const { onOwnAction } = await complete();

    await undo();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "1 order couldn't be put back. Check the board.",
      ),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(onOwnAction).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    "offers no way back on the face of a completed ticket (auto %s)",
    (auto_completed) => {
      render(
        <OrderCard
          order={makeOrder({ status: "completed", auto_completed })}
        />,
        { wrapper: TooltipProvider },
      );
      expect(
        screen.queryByRole("button", { name: /restore|move back/i }),
      ).not.toBeInTheDocument();
    },
  );

  it("has no Move back in a completed ticket's menu", async () => {
    render(
      <OrderCard
        order={makeOrder({ status: "completed", auto_completed: true })}
      />,
      { wrapper: TooltipProvider },
    );
    await openMore(userEvent.setup());
    expect(menuItem(/move back/i)).toBeNull();
  });

  it("offers no Undo toast for an earlier step", async () => {
    const onOwnAction = vi.fn();
    render(<OrderCard order={makeOrder()} onOwnAction={onOwnAction} />, {
      wrapper: TooltipProvider,
    });
    await userEvent.click(screen.getByRole("button", { name: "Mark ready" }));
    await waitFor(() => expect(onOwnAction).toHaveBeenCalledOnce());
    expect(toast).not.toHaveBeenCalled();
  });

  it("reports nothing when the server refuses the step", async () => {
    advanceOrder.mockResolvedValue({ success: false, error: "Nope" });
    const onOwnAction = vi.fn();
    render(<OrderCard order={ready()} onOwnAction={onOwnAction} />, {
      wrapper: TooltipProvider,
    });
    await userEvent.click(screen.getByRole("button", { name: "Complete" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Nope"));
    expect(onOwnAction).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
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

describe("OrderCard timer accessible name", () => {
  it.each([
    [0, "0 minutes since arrival"],
    [1, "1 minute since arrival"],
    [2, "2 minutes since arrival"],
  ])("reads %i minutes as '%s'", (minutes, label) => {
    render(
      <OrderCard
        order={makeOrder({
          created_at: new Date(Date.now() - minutes * 60_000).toISOString(),
        })}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByTitle("Time since the order arrived")).toHaveAttribute(
      "aria-label",
      label,
    );
  });

  it("keeps the late suffix on a single minute", () => {
    render(
      <TicketFooter
        status="preparing"
        awaitingArrival={false}
        ageMins={1}
        late
      />,
    );
    expect(screen.getByTitle("Time since the order arrived")).toHaveAttribute(
      "aria-label",
      "1 minute since arrival, late",
    );
  });
});

describe("OrderCard one-tap flow", () => {
  it.each([
    ["confirmed", "Start"],
    ["preparing", "Mark ready"],
    ["ready", "Complete"],
  ] as const)("labels the one primary button for %s as %s", (status, label) => {
    render(<OrderCard order={makeOrder({ status })} />, {
      wrapper: TooltipProvider,
    });
    expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
  });

  it("labels a pending order Start", () => {
    render(<OrderCard order={makeOrder({ status: "pending" })} />, {
      wrapper: TooltipProvider,
    });
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
  });

  it("moves the card at once on tap, with no undo bar or toast", async () => {
    const user = userEvent.setup();
    const { container } = render(<OrderCard order={makeOrder()} />, {
      wrapper: TooltipProvider,
    });
    await user.click(screen.getByRole("button", { name: "Mark ready" }));
    await waitFor(() =>
      expect(advanceOrder).toHaveBeenCalledWith("o1", "preparing"),
    );
    expect(screen.queryByText(/undo/i)).not.toBeInTheDocument();
    expect(container.querySelector(".undo-bar")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Complete" }),
    ).toBeInTheDocument();
  });

  it("offers no Start anyway on a booth that waits for arrival", () => {
    render(
      <OrderCard order={makeOrder({ status: "pending" })} awaitingArrival />,
      { wrapper: TooltipProvider },
    );
    expect(screen.queryByRole("button", { name: /start/i })).toBeNull();
    expect(screen.queryByText(/anyway/i)).not.toBeInTheDocument();
  });

  it("shows the stage pill for the current stage", () => {
    render(<OrderCard order={makeOrder({ status: "preparing" })} />, {
      wrapper: TooltipProvider,
    });
    expect(screen.getByText("Preparing")).toBeInTheDocument();
  });

  it("shows Not here yet and no timer before the customer arrives", () => {
    render(
      <OrderCard
        order={makeOrder({
          status: "pending",
          created_at: new Date(Date.now() - 30 * 60_000).toISOString(),
        })}
        awaitingArrival
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByText("Not here yet")).toBeInTheDocument();
    expect(screen.queryByTitle("Time since the order arrived")).toBeNull();
  });

  it("counts the timer from arrival, not from when the order was placed", () => {
    render(
      <OrderCard
        order={makeOrder({
          status: "preparing",
          created_at: new Date(Date.now() - 50 * 60_000).toISOString(),
          arrived_at: new Date(Date.now() - 3 * 60_000).toISOString(),
        })}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.getByTitle("Time since the order arrived")).toHaveAttribute(
      "aria-label",
      "3 minutes since arrival",
    );
  });
});

describe("OrderCard menu and cancel dialog", () => {
  it("lists Move back, Reprint label, Bump, a divider and Cancel order", async () => {
    const user = userEvent.setup();
    render(
      <OrderCard
        order={makeOrder({ status: "ready", print_status: "failed" })}
      />,
      {
        wrapper: TooltipProvider,
      },
    );
    await openMore(user);
    expect(menuItem(/move back/i)).toBeInTheDocument();
    expect(menuItem(/reprint label/i)).toBeInTheDocument();
    expect(menuItem(/bump to front/i)).toBeInTheDocument();
    expect(menuItem(/not collected/i)).toBeInTheDocument();
    expect(screen.getByRole("separator")).toBeInTheDocument();
    expect(menuItem(/cancel order/i)).toBeInTheDocument();
  });

  it("offers Not collected on an auto-completed Completed card", async () => {
    const user = userEvent.setup();
    render(
      <OrderCard
        order={makeOrder({ status: "completed", auto_completed: true })}
      />,
      { wrapper: TooltipProvider },
    );
    await openMore(user);
    expect(menuItem(/not collected/i)).toBeInTheDocument();
  });

  it("has no Cancel order for a paid order", async () => {
    const user = userEvent.setup();
    render(
      <OrderCard
        order={makeOrder({ status: "preparing", payment_status: "confirmed" })}
      />,
      { wrapper: TooltipProvider },
    );
    await openMore(user);
    expect(menuItem(/cancel order/i)).toBeNull();
  });

  it("moves back one step from the menu", async () => {
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder({ status: "ready" })} />, {
      wrapper: TooltipProvider,
    });
    await openMore(user);
    await user.click(menuItem(/move back/i)!);
    await waitFor(() =>
      expect(revertOrderAdvance).toHaveBeenCalledWith(
        "o1",
        "preparing",
        "ready",
        "not_required",
      ),
    );
  });

  it("reprints the label from the menu", async () => {
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder({ print_status: "failed" })} />, {
      wrapper: TooltipProvider,
    });
    await openMore(user);
    await user.click(menuItem(/reprint label/i)!);
    await waitFor(() => expect(reprintLabel).toHaveBeenCalledWith("o1"));
  });

  it("shows the notice, not a success, for a label asked for again", async () => {
    vi.mocked(toast.success).mockReset();
    reprintLabel.mockResolvedValue({ success: true, notice: "Asked again." });
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder({ print_status: "failed" })} />, {
      wrapper: TooltipProvider,
    });
    await openMore(user);
    await user.click(menuItem(/reprint label/i)!);
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith("Asked again."),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("asks Cancel order? with the plain copy and cancels on Yes, cancel", async () => {
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder()} />, { wrapper: TooltipProvider });
    await openMore(user);
    await user.click(menuItem(/cancel order/i)!);
    expect(await screen.findByText("Cancel order?")).toBeInTheDocument();
    expect(
      screen.getByText("The customer sees it as cancelled."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go back" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Yes, cancel" }));
    await waitFor(() => expect(cancelOrder).toHaveBeenCalled());
  });
});

describe("OrderCard attention bands", () => {
  it("shows a blue Check payment band and only that button when the customer says paid", () => {
    render(
      <OrderCard
        order={makeOrder({ status: "preparing", payment_status: "claimed" })}
      />,
      { wrapper: TooltipProvider },
    );
    expect(
      screen.getByText("Says paid").closest("[data-band]"),
    ).toHaveAttribute("data-band", "blue");
    expect(
      screen.getByRole("link", { name: /check payment/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark ready" })).toBeNull();
  });

  it("shows a red band that reprints when tapped after a failed label", async () => {
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder({ print_status: "failed" })} />, {
      wrapper: TooltipProvider,
    });
    const band = screen.getByText("Label did not print").closest("[data-band]");
    expect(band).toHaveAttribute("data-band", "red");
    await user.click(
      screen.getByRole("button", { name: /label did not print/i }),
    );
    await waitFor(() => expect(reprintLabel).toHaveBeenCalledWith("o1"));
  });

  it("shows an amber ready-too-long band and marks the timer Late", () => {
    render(
      <OrderCard
        order={makeOrder({
          status: "ready",
          ready_at: new Date(Date.now() - 15 * 60_000).toISOString(),
        })}
      />,
      { wrapper: TooltipProvider },
    );
    const band = screen.getByText(/Ready 15m, not collected/);
    expect(band.closest("[data-band]")).toHaveAttribute("data-band", "amber");
    expect(screen.getByText(/Late/)).toBeInTheDocument();
  });

  it("shows an amber passed-over band", () => {
    render(<OrderCard order={makeOrder()} overtaken />, {
      wrapper: TooltipProvider,
    });
    expect(screen.getByText("Missed this one?")).toBeInTheDocument();
    expect(screen.getByText("A later order is done")).toBeInTheDocument();
  });

  it("exposes the card's theme", () => {
    const { container } = render(<OrderCard order={makeOrder()} />, {
      wrapper: TooltipProvider,
    });
    expect(container.querySelector("[data-card-theme='clean']")).not.toBeNull();
  });
});

describe("OrderCard reprint menu item", () => {
  it("offers Print label for a started order that was never sent", async () => {
    const user = userEvent.setup();
    render(
      <OrderCard
        order={makeOrder({
          status: "preparing",
          payment_status: "not_required",
          print_status: "not_required",
        })}
        printsLabels
      />,
      { wrapper: TooltipProvider },
    );
    await openMore(user);
    await user.click(menuItem(/print label/i)!);
    await waitFor(() => expect(reprintLabel).toHaveBeenCalledWith("o1"));
  });

  it.each([
    { status: "pending", payment_status: "not_required" },
    { status: "preparing", payment_status: "claimed" },
    { status: "preparing", payment_status: "not_required", is_test: true },
  ] as const)("offers no label for %o", async (over) => {
    const user = userEvent.setup();
    render(
      <OrderCard
        order={makeOrder({ ...over, print_status: "not_required" })}
        printsLabels
      />,
      { wrapper: TooltipProvider },
    );
    await openMore(user);
    expect(menuItem(/print label/i)).toBeNull();
  });

  it.each(["queued", "sent", "printed", "not_required"] as const)(
    "hides Reprint label once the label is %s",
    async (print_status) => {
      const user = userEvent.setup();
      render(<OrderCard order={makeOrder({ print_status })} />, {
        wrapper: TooltipProvider,
      });
      await openMore(user);
      expect(menuItem(/reprint label/i)).toBeNull();
    },
  );
});

describe("OrderCard claimed payment warning", () => {
  const warning = /The customer says they paid/;
  const card = (overrides: Partial<BoardOrder>) => (
    <TooltipProvider>
      <OrderCard order={makeOrder(overrides)} />
    </TooltipProvider>
  );

  it("warns in the cancel dialog that cancelling does not refund", async () => {
    const user = userEvent.setup();
    render(card({ payment_status: "claimed" }));
    await openMore(user);
    await user.click(menuItem(/cancel order/i)!);
    expect(await screen.findByText(warning)).toHaveTextContent(
      "cancelling does not refund them",
    );
  });

  it.each(["pending", "not_required"] as const)(
    "keeps the plain cancel copy for a %s payment",
    async (payment_status) => {
      const user = userEvent.setup();
      render(card({ payment_status }));
      await openMore(user);
      await user.click(menuItem(/cancel order/i)!);
      expect(
        await screen.findByText("The customer sees it as cancelled."),
      ).toBeInTheDocument();
      expect(screen.queryByText(warning)).toBeNull();
    },
  );

  it("adds the warning when the claim arrives with the dialog open", async () => {
    const user = userEvent.setup();
    const { rerender } = render(card({ payment_status: "pending" }));
    await openMore(user);
    await user.click(menuItem(/cancel order/i)!);
    expect(screen.queryByText(warning)).toBeNull();
    rerender(card({ payment_status: "claimed" }));
    expect(await screen.findByText(warning)).toBeInTheDocument();
  });

  it("warns in the no-show dialog when a claim arrives while it is open", async () => {
    const user = userEvent.setup();
    const { rerender } = render(card({ status: "ready" }));
    await openMore(user);
    await user.click(menuItem(/not collected/i)!);
    expect(
      await screen.findByText(/counts it as a no-show/),
    ).toBeInTheDocument();
    expect(screen.queryByText(warning)).toBeNull();
    rerender(card({ status: "ready", payment_status: "claimed" }));
    expect(await screen.findByText(warning)).toHaveTextContent(
      "can't be marked as not collected",
    );
  });
});

describe("OrderCard: Customer is here", () => {
  const ITEM = { name: "Customer is here" };

  async function openMenu(
    order: Partial<BoardOrder>,
    boothIds: string[] = ["b1"],
  ) {
    const user = userEvent.setup();
    render(
      <CheckInBoothsProvider boothIds={boothIds}>
        <OrderCard order={makeOrder(order)} awaitingArrival />
      </CheckInBoothsProvider>,
    );
    await user.click(screen.getByRole("button", { name: /more actions/i }));
    return user;
  }

  it("checks the customer in from a waiting ticket, with no Start button", async () => {
    checkInCustomer.mockResolvedValue({ success: true, status: "preparing" });
    const user = await openMenu({ status: "pending" });
    await user.click(screen.getByRole("menuitem", ITEM));
    expect(checkInCustomer).toHaveBeenCalledWith("o1");
    expect(
      await screen.findByRole("button", { name: "Mark ready" }),
    ).toBeInTheDocument();
  });

  // A booth on tap, or one read without the column, is simply not listed.
  it.each([
    ["a tap booth", { status: "pending" as const }, []],
    [
      "an unsent payment",
      { status: "pending" as const, payment_status: "pending" as const },
      ["b1"],
    ],
    [
      "a claimed payment",
      { status: "pending" as const, payment_status: "claimed" as const },
      ["b1"],
    ],
    ["a started order", { status: "preparing" as const }, ["b1"]],
  ])("is not offered for %s", async (_name, order, boothIds) => {
    await openMenu(order, boothIds);
    expect(screen.queryByRole("menuitem", ITEM)).toBeNull();
  });
});

describe("OrderCard: retrying Customer is here", () => {
  it("calls the server again after a transport failure", async () => {
    checkInCustomer
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ success: true, status: "preparing" });
    const user = userEvent.setup();
    render(
      <CheckInBoothsProvider boothIds={["b1"]}>
        <OrderCard order={makeOrder({ status: "pending" })} awaitingArrival />
      </CheckInBoothsProvider>,
    );
    await user.click(screen.getByRole("button", { name: /more actions/i }));
    await user.click(
      screen.getByRole("menuitem", { name: "Customer is here" }),
    );
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    const options = vi.mocked(toast.error).mock.calls[0]?.[1] as unknown as {
      action: { onClick: () => void };
    };
    options.action.onClick();

    await waitFor(() => expect(checkInCustomer).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByRole("button", { name: "Mark ready" }),
    ).toBeInTheDocument();
  });
});

// Presses Retry on the transport-failure toast, as the vendor would.
async function tapRetry() {
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  const options = vi.mocked(toast.error).mock.calls[0]?.[1] as unknown as {
    action: { onClick: () => void };
  };
  options.action.onClick();
}

describe("OrderCard: retrying after a transport failure", () => {
  const offline = () => new TypeError("Failed to fetch");

  it("bumps again", async () => {
    bumpOrder.mockRejectedValueOnce(offline());
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder({ priority_bumped_at: null })} />, {
      wrapper: TooltipProvider,
    });
    await openMore(user);
    await user.click(screen.getByRole("menuitem", { name: /bump to front/i }));

    await tapRetry();

    await waitFor(() => expect(bumpOrder).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByLabelText(/manually bumped to the front/i),
    ).toBeInTheDocument();
  });

  it("reprints again", async () => {
    reprintLabel.mockRejectedValueOnce(offline());
    const user = userEvent.setup();
    render(<OrderCard order={makeOrder({ print_status: "failed" })} />, {
      wrapper: TooltipProvider,
    });
    await openMore(user);
    await user.click(screen.getByRole("menuitem", { name: /reprint label/i }));

    await tapRetry();

    await waitFor(() => expect(reprintLabel).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Label sent to the printer"),
    );
  });
});
