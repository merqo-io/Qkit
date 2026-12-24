// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WalkupOrderDialog } from "./walkup-order-dialog";
import { toast } from "sonner";

const { getWalkupMenu, placeWalkupOrder, checkWalkupDiscountCode } = vi.hoisted(
  () => ({
    getWalkupMenu: vi.fn(),
    placeWalkupOrder: vi.fn(),
    checkWalkupDiscountCode: vi.fn(),
  }),
);

const { setItemAvailability } = vi.hoisted(() => ({
  setItemAvailability: vi.fn(),
}));

vi.mock("./walkup-menu-actions", () => ({ getWalkupMenu }));
vi.mock("./item-availability-actions", () => ({ setItemAvailability }));
vi.mock("./walkup-actions", () => ({
  placeWalkupOrder,
  checkWalkupDiscountCode,
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const BOOTHS = [{ id: "b1", name: "Kopi Corner" }];

beforeEach(() => {
  vi.clearAllMocks();
  getWalkupMenu.mockResolvedValue({
    menuItems: [
      {
        id: "m1",
        name: "Kopi",
        description: "",
        available: true,
        price_cents: 350,
      },
    ],
    remaining: {},
    expectsPayment: false,
    paymentKind: null,
  });
  placeWalkupOrder.mockResolvedValue({
    success: true,
    orderNumber: "0009",
    accessToken: "tok",
    payment: null,
  });
});

const PAID_MENU = {
  menuItems: [
    {
      id: "m1",
      name: "Kopi",
      description: "",
      available: true,
      price_cents: 350,
    },
  ],
  remaining: {},
  expectsPayment: true,
  paymentKind: "paynow",
};

const UNPAID_ORDER = {
  success: true,
  orderNumber: "0009",
  accessToken: "tok",
  payment: {
    orderId: "order-1",
    amountCents: 350,
    transactionId: "tx-1",
  },
};

async function placeUnpaidOrder(onOpenChange = vi.fn()) {
  getWalkupMenu.mockResolvedValue(PAID_MENU);
  placeWalkupOrder.mockResolvedValue(UNPAID_ORDER);
  const user = userEvent.setup();
  render(
    <WalkupOrderDialog
      open={true}
      onOpenChange={onOpenChange}
      booths={BOOTHS}
      initialBoothId="b1"
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Kopi" }));
  await user.click(screen.getByRole("button", { name: /add order · 1 item/i }));
  await screen.findByRole("button", { name: "Done" });
  return { user, onOpenChange };
}

describe("WalkupOrderDialog", () => {
  it("puts the booth select and Manage stock on one row for several booths", async () => {
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={vi.fn()}
        booths={[...BOOTHS, { id: "b2", name: "Teh Stall" }]}
      />,
    );
    const stock = await screen.findByRole("button", { name: "Manage stock" });
    const booth = screen.getByRole("combobox", { name: "Booth" });
    expect(stock.parentElement).toBe(booth.parentElement);
  });

  it("recovers the submit button after a rejected action", async () => {
    placeWalkupOrder.mockRejectedValueOnce(new Error("Network unavailable"));
    const user = userEvent.setup();
    render(
      <WalkupOrderDialog open={true} onOpenChange={vi.fn()} booths={BOOTHS} />,
    );
    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    await user.click(
      screen.getByRole("button", { name: /add order · 1 item/i }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /add order · 1 item/i }),
      ).toBeEnabled(),
    );
    expect(toast.error).toHaveBeenCalled();
  });

  it("ignores a menu response from an earlier dialog opening", async () => {
    let resolveOld!: (value: unknown) => void;
    getWalkupMenu.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOld = resolve;
        }),
    );
    const props = { onOpenChange: vi.fn(), booths: BOOTHS };
    const { rerender } = render(<WalkupOrderDialog {...props} open={true} />);
    rerender(<WalkupOrderDialog {...props} open={false} />);
    rerender(<WalkupOrderDialog {...props} open={true} />);
    await screen.findByText("Kopi");
    await act(async () =>
      resolveOld({
        menuItems: [],
        remaining: {},
        expectsPayment: false,
        paymentKind: null,
      }),
    );
    expect(screen.getByText("Kopi")).toBeInTheDocument();
  });

  it("surfaces a failed menu request instead of remaining in loading state", async () => {
    getWalkupMenu.mockRejectedValueOnce(new Error("Network unavailable"));
    render(
      <WalkupOrderDialog open={true} onOpenChange={vi.fn()} booths={BOOTHS} />,
    );
    await waitFor(() =>
      expect(screen.queryByText("Loading menu…")).not.toBeInTheDocument(),
    );
    expect(toast.error).toHaveBeenCalled();
  });
  it("loads the booth's menu once opened", async () => {
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={vi.fn()}
        booths={BOOTHS}
        initialBoothId="b1"
      />,
    );
    expect(getWalkupMenu).toHaveBeenCalledWith("b1");
    expect(await screen.findByText("Kopi")).toBeInTheDocument();
  });

  it("adds a plain item and submits a walk-up order", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={onOpenChange}
        booths={BOOTHS}
        initialBoothId="b1"
      />,
    );

    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    await user.click(
      screen.getByRole("button", { name: /add order · 1 item/i }),
    );

    await waitFor(() => expect(placeWalkupOrder).toHaveBeenCalled());
    const [boothId, input, paid] = placeWalkupOrder.mock.calls[0];
    expect(boothId).toBe("b1");
    expect(input.customerName).toBe("Walk-up");
    expect(input.items).toEqual([
      { menuItemId: "m1", name: "Kopi", price_cents: 350, quantity: 1 },
    ]);
    expect(paid).toBe(false);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("has no payment control before the order is placed", async () => {
    getWalkupMenu.mockResolvedValue(PAID_MENU);
    const user = userEvent.setup();
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={vi.fn()}
        booths={BOOTHS}
        initialBoothId="b1"
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    expect(
      screen.queryByRole("switch", { name: "Payment collected" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/payment comes next/i)).toBeInTheDocument();
  });

  it("says nothing about payment for a free order at a booth that takes payment", async () => {
    const free = { ...PAID_MENU.menuItems[0]!, price_cents: 0 };
    getWalkupMenu.mockResolvedValue({ ...PAID_MENU, menuItems: [free] });
    placeWalkupOrder.mockResolvedValue({
      ...UNPAID_ORDER,
      payment: { ...UNPAID_ORDER.payment, amountCents: 0 },
    });
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={onOpenChange}
        booths={BOOTHS}
        initialBoothId="b1"
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    expect(screen.queryByText(/payment comes next/i)).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /add order · 1 item/i }),
    );
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(
      screen.queryByRole("button", { name: "Done" }),
    ).not.toBeInTheDocument();
  });

  it("tells the board which order it placed, and when", async () => {
    const onPlacing = vi.fn();
    const onPlaced = vi.fn();
    const user = userEvent.setup();
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={vi.fn()}
        booths={BOOTHS}
        initialBoothId="b1"
        onPlacing={onPlacing}
        onPlaced={onPlaced}
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    await user.click(
      screen.getByRole("button", { name: /add order · 1 item/i }),
    );
    await waitFor(() => expect(onPlaced).toHaveBeenCalledWith("b1", "0009"));
    expect(onPlacing).toHaveBeenCalledTimes(1);
  });

  it("says nothing about payment at a booth that takes none", async () => {
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={vi.fn()}
        booths={BOOTHS}
        initialBoothId="b1"
      />,
    );
    await screen.findByText("Kopi");
    expect(screen.queryByText(/payment/i)).not.toBeInTheDocument();
  });

  it("shows the amount and a link to paykit's counter view once an unpaid order is placed", async () => {
    const { onOpenChange } = await placeUnpaidOrder();

    expect(placeWalkupOrder.mock.calls[0][2]).toBe(false);
    expect(
      screen.getByRole("heading", { name: "Collect payment for order #0009" }),
    ).toBeInTheDocument();
    expect(screen.getByText("S$3.50")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /open payment screen/i });
    expect(new URL(link.getAttribute("href") ?? "").pathname).toBe(
      "/dashboard/counter/tx-1",
    );
    expect(
      new URL(link.getAttribute("href") ?? "").searchParams.get("return_to"),
    ).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("closes on Done", async () => {
    const { user, onOpenChange } = await placeUnpaidOrder();

    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("points staff at the ticket when paykit could not be reached", async () => {
    getWalkupMenu.mockResolvedValue(PAID_MENU);
    placeWalkupOrder.mockResolvedValue({
      ...UNPAID_ORDER,
      payment: { ...UNPAID_ORDER.payment, transactionId: null },
    });
    const user = userEvent.setup();
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={vi.fn()}
        booths={BOOTHS}
        initialBoothId="b1"
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    await user.click(
      screen.getByRole("button", { name: /add order · 1 item/i }),
    );

    expect(
      await screen.findByText(/payment screen could not load/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /open payment screen/i }),
    ).not.toBeInTheDocument();
  });

  it("names the order by the number on its ticket", async () => {
    getWalkupMenu.mockResolvedValue(PAID_MENU);
    placeWalkupOrder.mockResolvedValue({
      ...UNPAID_ORDER,
      orderNumber: "0847",
    });
    const displayNumber = vi.fn(() => "003");
    const user = userEvent.setup();
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={vi.fn()}
        booths={BOOTHS}
        initialBoothId="b1"
        displayNumber={displayNumber}
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    await user.click(
      screen.getByRole("button", { name: /add order · 1 item/i }),
    );

    expect(
      await screen.findByRole("heading", {
        name: "Collect payment for order #003",
      }),
    ).toBeInTheDocument();
    expect(displayNumber).toHaveBeenCalledWith("b1", "0847");
    expect(toast.success).toHaveBeenCalledWith("Order #003 added to the board");
  });

  describe("at an event booth", () => {
    const EVENT_BOOTHS = [
      { id: "b1", name: "Event Stall", walkup_default: true },
    ];

    it("clears for the next customer instead of closing", async () => {
      const user = userEvent.setup();
      const onOpenChange = vi.fn();
      render(
        <WalkupOrderDialog
          open={true}
          onOpenChange={onOpenChange}
          booths={EVENT_BOOTHS}
          initialBoothId="b1"
        />,
      );
      await user.click(await screen.findByRole("button", { name: "Kopi" }));
      await user.click(
        screen.getByRole("button", { name: /add order · 1 item/i }),
      );

      expect(
        await screen.findByRole("button", { name: /add items to order/i }),
      ).toBeDisabled();
      expect(onOpenChange).not.toHaveBeenCalled();
      expect(toast.success).toHaveBeenCalledWith(
        "Order #0009 added to the board",
      );
      // Stock is re-read behind the cleared form.
      await waitFor(() => expect(getWalkupMenu).toHaveBeenCalledTimes(2));
      expect(screen.queryByText("Loading menu…")).not.toBeInTheDocument();
    });

    it("shows the refreshed stock for the next customer", async () => {
      getWalkupMenu
        .mockResolvedValueOnce({
          menuItems: PAID_MENU.menuItems,
          remaining: { m1: 2 },
          expectsPayment: false,
          paymentKind: null,
        })
        .mockResolvedValueOnce({
          menuItems: PAID_MENU.menuItems,
          remaining: { m1: 1 },
          expectsPayment: false,
          paymentKind: null,
        });
      const user = userEvent.setup();
      render(
        <WalkupOrderDialog
          open={true}
          onOpenChange={vi.fn()}
          booths={EVENT_BOOTHS}
          initialBoothId="b1"
        />,
      );
      expect(await screen.findByText("2 left")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Kopi" }));
      await user.click(
        screen.getByRole("button", { name: /add order · 1 item/i }),
      );

      expect(await screen.findByText("1 left")).toBeInTheDocument();
    });

    it("returns to order entry on Done", async () => {
      getWalkupMenu.mockResolvedValue(PAID_MENU);
      placeWalkupOrder.mockResolvedValue(UNPAID_ORDER);
      const user = userEvent.setup();
      const onOpenChange = vi.fn();
      render(
        <WalkupOrderDialog
          open={true}
          onOpenChange={onOpenChange}
          booths={EVENT_BOOTHS}
          initialBoothId="b1"
        />,
      );
      await user.click(await screen.findByRole("button", { name: "Kopi" }));
      await user.click(
        screen.getByRole("button", { name: /add order · 1 item/i }),
      );
      await user.click(await screen.findByRole("button", { name: "Done" }));

      expect(
        await screen.findByRole("heading", { name: "New walk-up order" }),
      ).toBeInTheDocument();
      expect(onOpenChange).not.toHaveBeenCalled();
    });
  });

  it("shows a no-booths state instead of fetching a menu", () => {
    render(
      <WalkupOrderDialog open={true} onOpenChange={vi.fn()} booths={[]} />,
    );
    expect(
      screen.getByText(/no open booths to take a walk-up order for/i),
    ).toBeInTheDocument();
    expect(getWalkupMenu).not.toHaveBeenCalled();
  });

  it("disables submit with an empty cart", async () => {
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={vi.fn()}
        booths={BOOTHS}
        initialBoothId="b1"
      />,
    );
    await screen.findByText("Kopi");
    expect(
      screen.getByRole("button", { name: /add items to order/i }),
    ).toBeDisabled();
  });

  describe("discount code", () => {
    async function openWithItem() {
      const user = userEvent.setup();
      render(
        <WalkupOrderDialog
          open={true}
          onOpenChange={vi.fn()}
          booths={BOOTHS}
          initialBoothId="b1"
        />,
      );
      await user.click(await screen.findByRole("button", { name: "Kopi" }));
      return user;
    }

    it("shows an optional discount code field", async () => {
      await openWithItem();
      expect(screen.getByLabelText(/discount code/i)).toBeInTheDocument();
    });

    it("shows the discount and the lower total once a code is applied", async () => {
      checkWalkupDiscountCode.mockResolvedValue({
        success: true,
        code: "TEN",
        discountCents: 50,
        label: null,
      });
      const user = await openWithItem();
      await user.type(screen.getByLabelText(/discount code/i), "ten");
      await user.click(screen.getByRole("button", { name: "Apply" }));
      expect(await screen.findByText("Subtotal")).toBeInTheDocument();
      expect(screen.getByText(/Discount TEN/)).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /add order · 1 item · S\$3\.00/i }),
      ).toBeInTheDocument();
    });

    it("hints to tap Apply while a typed code is not yet applied", async () => {
      checkWalkupDiscountCode.mockResolvedValue({
        success: true,
        code: "TEN",
        discountCents: 50,
        label: null,
      });
      const user = await openWithItem();
      expect(
        screen.queryByText("Tap Apply to see the discount"),
      ).not.toBeInTheDocument();
      await user.type(screen.getByLabelText(/discount code/i), "ten");
      expect(
        screen.getByText("Tap Apply to see the discount"),
      ).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Apply" }));
      await screen.findByText("Subtotal");
      expect(
        screen.queryByText("Tap Apply to see the discount"),
      ).not.toBeInTheDocument();
    });

    it("sends the code with the order", async () => {
      const user = await openWithItem();
      await user.type(screen.getByLabelText(/discount code/i), "TEN");
      await user.click(
        screen.getByRole("button", { name: /add order · 1 item/i }),
      );
      await waitFor(() => expect(placeWalkupOrder).toHaveBeenCalled());
      expect(placeWalkupOrder.mock.calls[0]?.[1]).toMatchObject({
        discountCode: "TEN",
      });
    });

    it("sends no code when the field is empty", async () => {
      const user = await openWithItem();
      await user.click(
        screen.getByRole("button", { name: /add order · 1 item/i }),
      );
      await waitFor(() => expect(placeWalkupOrder).toHaveBeenCalled());
      expect(placeWalkupOrder.mock.calls[0]?.[1].discountCode).toBeUndefined();
    });

    it("keeps the code and the cart when the code is refused", async () => {
      placeWalkupOrder.mockResolvedValue({
        success: false,
        error: "Code not valid",
      });
      const user = await openWithItem();
      await user.type(screen.getByLabelText(/discount code/i), "NOPE");
      await user.click(
        screen.getByRole("button", { name: /add order · 1 item/i }),
      );
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith("Code not valid"),
      );
      expect(screen.getByLabelText(/discount code/i)).toHaveValue("NOPE");
      expect(
        screen.getByRole("button", { name: /add order · 1 item/i }),
      ).toBeEnabled();
    });

    it("shows an inline error for a code that does not apply", async () => {
      checkWalkupDiscountCode.mockResolvedValue({
        success: false,
        error: "Code not valid",
      });
      const user = await openWithItem();
      await user.type(screen.getByLabelText(/discount code/i), "NOPE");
      await user.click(screen.getByRole("button", { name: "Apply" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Code not valid",
      );
      expect(screen.getByLabelText(/discount code/i)).toHaveValue("NOPE");
    });
  });
});

describe("WalkupOrderDialog booth name and memory", () => {
  it("names the booth by the Add order button and remembers it after placing", async () => {
    window.localStorage.clear();
    const user = userEvent.setup();
    render(
      <WalkupOrderDialog
        open
        onOpenChange={vi.fn()}
        initialBoothId="b2"
        booths={[
          { id: "b1", name: "Kopi Cart" },
          { id: "b2", name: "Teh Stand" },
        ]}
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    expect(screen.getByText("Teh Stand", { selector: "p span" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: /^Add order/ }));
    await waitFor(() =>
      expect(window.localStorage.getItem("qkit:last-board-booth")).toBe("b2"),
    );
  });
});

describe("WalkupOrderDialog sections, stepper and stock", () => {
  const SECTIONED_MENU = {
    menuItems: [
      {
        id: "m1",
        name: "Kopi",
        available: true,
        price_cents: 350,
        category: "d",
      },
      {
        id: "m2",
        name: "Rice",
        available: true,
        price_cents: 500,
        category: "f",
      },
    ],
    categories: [
      { id: "d", label: "Drinks" },
      { id: "f", label: "Mains" },
    ],
    remaining: {},
    expectsPayment: false,
    paymentKind: null,
  };

  function open() {
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={vi.fn()}
        booths={BOOTHS}
        initialBoothId="b1"
      />,
    );
  }

  it("shows section chips from the booth's categories", async () => {
    getWalkupMenu.mockResolvedValue(SECTIONED_MENU);
    open();
    expect(
      await screen.findByRole("navigation", { name: "Menu sections" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Drinks" })).toBeInTheDocument();
  });

  it("shows the empty order prompt, then a stepper line with its price and total", async () => {
    const user = userEvent.setup();
    open();
    expect(
      await screen.findByText("Tap items to add them"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Kopi" }));
    await user.click(screen.getByRole("button", { name: "Kopi" }));
    expect(screen.queryByText("Tap items to add them")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Decrease Kopi" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("S$7.00").length).toBeGreaterThanOrEqual(2);
    await user.click(screen.getByRole("button", { name: "Decrease Kopi" }));
    expect(screen.getByTestId("qty-m1")).toHaveTextContent("1");
  });

  it("flips an item sold out in Manage stock mode without adding it", async () => {
    const user = userEvent.setup();
    setItemAvailability.mockResolvedValue({ success: true });
    open();
    await user.click(
      await screen.findByRole("button", { name: "Manage stock" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Kopi: mark sold out" }),
    );
    expect(setItemAvailability).toHaveBeenCalledWith("b1", "m1", false);
    expect(
      await screen.findByRole("button", { name: "Kopi: back in stock" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Tap items to add them")).toBeInTheDocument();
  });

  it("shows the loading text while the menu loads", async () => {
    const menuGate: { resolve?: (v: typeof SECTIONED_MENU) => void } = {};
    getWalkupMenu.mockReturnValueOnce(
      new Promise<typeof SECTIONED_MENU>((r) => {
        menuGate.resolve = r;
      }),
    );
    open();
    expect(await screen.findByText("Loading menu\u2026")).toBeInTheDocument();
    menuGate.resolve?.(SECTIONED_MENU);
    await screen.findByRole("button", { name: "Kopi" });
    expect(screen.queryByText("Loading menu\u2026")).not.toBeInTheDocument();
  });

  it("ignores repeat taps while a stock change is in flight", async () => {
    const user = userEvent.setup();
    const stockGate: { resolve?: (v: { success: true }) => void } = {};
    setItemAvailability.mockReturnValueOnce(
      new Promise<{ success: true }>((r) => {
        stockGate.resolve = r;
      }),
    );
    open();
    await user.click(
      await screen.findByRole("button", { name: "Manage stock" }),
    );
    const card = screen.getByRole("button", { name: "Kopi: mark sold out" });
    await user.click(card);
    expect(card).toHaveAttribute("aria-busy", "true");
    expect(card).toBeDisabled();
    await user.click(card);
    expect(setItemAvailability).toHaveBeenCalledTimes(1);
    stockGate.resolve?.({ success: true });
    expect(
      await screen.findByRole("button", { name: "Kopi: back in stock" }),
    ).not.toHaveAttribute("aria-busy");
  });

  it("shows a toast and re-enables the card when the stock change rejects", async () => {
    const user = userEvent.setup();
    setItemAvailability.mockRejectedValueOnce(new Error("network"));
    open();
    await user.click(
      await screen.findByRole("button", { name: "Manage stock" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Kopi: mark sold out" }),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Could not update stock. Try again.",
      ),
    );
    const card = await screen.findByRole("button", {
      name: "Kopi: mark sold out",
    });
    expect(card).not.toBeDisabled();
    expect(card).not.toHaveAttribute("aria-busy");
  });
});

describe("WalkupOrderDialog closing", () => {
  async function renderDialog() {
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={onOpenChange}
        booths={BOOTHS}
        initialBoothId="b1"
      />,
    );
    await screen.findByRole("button", { name: "Kopi" });
    return { user, onOpenChange };
  }

  // Radix starts listening a tick after the dialog mounts, and jsdom gives the
  // body `pointer-events: none`, which userEvent refuses to click.
  async function tapOutside() {
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
  }

  it("closes an empty cart at once, from Cancel, X, Escape or outside", async () => {
    const { user, onOpenChange } = await renderDialog();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.keyboard("{Escape}");
    await tapOutside();
    expect(onOpenChange.mock.calls).toEqual([
      [false],
      [false],
      [false],
      [false],
    ]);
    expect(screen.queryByText("Discard this order?")).not.toBeInTheDocument();
  });

  it("ignores an outside tap while the cart has items", async () => {
    const { user, onOpenChange } = await renderDialog();
    await user.click(screen.getByRole("button", { name: "Kopi" }));
    await tapOutside();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.queryByText("Discard this order?")).not.toBeInTheDocument();
  });

  it.each(["Cancel", "Close", "Escape"])(
    "asks before %s throws the cart away",
    async (way) => {
      const { user, onOpenChange } = await renderDialog();
      await user.click(screen.getByRole("button", { name: "Kopi" }));
      if (way === "Escape") await user.keyboard("{Escape}");
      else await user.click(screen.getByRole("button", { name: way }));
      expect(screen.getByText("Discard this order?")).toBeInTheDocument();
      expect(onOpenChange).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Discard order" }));
      expect(onOpenChange).toHaveBeenCalledWith(false);
    },
  );
});

describe("WalkupOrderDialog idempotency key", () => {
  const keys = () =>
    placeWalkupOrder.mock.calls.map((call) => call[3] as string);

  async function renderWithItem() {
    const user = userEvent.setup();
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={vi.fn()}
        booths={[{ ...BOOTHS[0]!, walkup_default: true }]}
        initialBoothId="b1"
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    const submit = () =>
      user.click(screen.getByRole("button", { name: /add order · \d/i }));
    return { user, submit };
  }

  it("keeps the key across retries and renews it when the cart changes", async () => {
    placeWalkupOrder.mockRejectedValue(new Error("network"));
    const { user, submit } = await renderWithItem();
    await submit();
    await submit();
    await user.click(screen.getByRole("button", { name: "Increase Kopi" }));
    await submit();
    const [first, retry, changed] = keys();
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(retry).toBe(first);
    expect(changed).not.toBe(first);
  });

  it("uses a new key for the next order after a success", async () => {
    const { user, submit } = await renderWithItem();
    await submit();
    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    await submit();
    const [first, second] = keys();
    expect(second).not.toBe(first);
  });
});

describe("WalkupOrderDialog replayed order", () => {
  async function submitOrder() {
    getWalkupMenu.mockResolvedValue(PAID_MENU);
    const onPlaced = vi.fn();
    const user = userEvent.setup();
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={vi.fn()}
        booths={BOOTHS}
        initialBoothId="b1"
        onPlaced={onPlaced}
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    const submit = () =>
      user.click(screen.getByRole("button", { name: /add order · 1 item/i }));
    await submit();
    return { submit, onPlaced };
  }

  it("says it was already placed and shows the stored amount", async () => {
    placeWalkupOrder.mockResolvedValue({
      ...UNPAID_ORDER,
      replayed: true,
      payment: { ...UNPAID_ORDER.payment, amountCents: 900 },
    });
    await submitOrder();
    expect(toast.success).toHaveBeenCalledWith(
      "Order #0009 was already placed. Later changes to the name or discount were not applied.",
    );
    expect(await screen.findByText(/9\.00/)).toBeInTheDocument();
  });

  it("keeps the cart and takes a new key when that order was cancelled", async () => {
    placeWalkupOrder.mockResolvedValue({
      success: true,
      orderNumber: "0009",
      accessToken: "tok",
      replayed: true,
      cancelled: true,
      payment: null,
    });
    const { submit, onPlaced } = await submitOrder();
    expect(toast.error).toHaveBeenCalledWith(
      "Order #0009 was cancelled. Add it again to place a new order.",
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(onPlaced).toHaveBeenCalledWith("b1", null);
    expect(
      screen.queryByRole("button", { name: "Done" }),
    ).not.toBeInTheDocument();
    await submit();
    const [first, second] = placeWalkupOrder.mock.calls.map((call) => call[3]);
    expect(second).not.toBe(first);
  });
});

describe("WalkupOrderDialog while sending", () => {
  it("cannot be closed, and can again once the send fails", async () => {
    const gate: { fail?: (e: Error) => void } = {};
    placeWalkupOrder.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          gate.fail = reject;
        }),
    );
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    render(
      <WalkupOrderDialog
        open={true}
        onOpenChange={onOpenChange}
        booths={BOOTHS}
        initialBoothId="b1"
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Kopi" }));
    await user.click(
      screen.getByRole("button", { name: /add order · 1 item/i }),
    );
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.keyboard("{Escape}");
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.queryByText("Discard this order?")).not.toBeInTheDocument();

    await act(async () => gate.fail?.(new Error("network")));
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
    await user.keyboard("{Escape}");
    expect(screen.getByText("Discard this order?")).toBeInTheDocument();
  });
});
