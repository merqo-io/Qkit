// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArriveCheckIn } from "./arrive-check-in";
import { ARRIVAL_AFTER_PAYMENT } from "../[orderNumber]/order-status-copy";
import { addRecentOrder } from "@/lib/recent-orders";

const h = vi.hoisted(() => ({
  pollOrder: vi.fn(),
  confirmArrival: vi.fn(),
  goToPay: vi.fn(),
}));
vi.mock("../[orderNumber]/status-actions", () => ({
  pollOrder: h.pollOrder,
  confirmArrival: h.confirmArrival,
}));
vi.mock("@/lib/go-to-pay", () => ({ goToPay: h.goToPay }));

const START = /i'm here, start order/i;

function save(orderNumber: string | undefined, token = `t-${orderNumber}`) {
  addRecentOrder({ boothId: "b1", orderNumber, token, customerName: "Ada" });
}

function statuses(map: Record<string, string>) {
  h.pollOrder.mockImplementation(async (_b: string, number: string) =>
    map[number] ? { status: map[number] } : null,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  h.confirmArrival.mockResolvedValue({ success: true });
});

describe("ArriveCheckIn", () => {
  it.each([
    ["qr_scan", /tell the staff your order number/i],
    ["tap", /open your order page and tap/i],
    ["unknown", /ask the staff for help with your order number/i],
  ] as const)(
    "says the way out on a %s booth with no saved order",
    async (method, text) => {
      render(<ArriveCheckIn boothId="b1" method={method} />);
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    },
  );

  it("starts nothing until the customer taps, then links the order", async () => {
    save("0007");
    statuses({ "0007": "pending" });
    render(<ArriveCheckIn boothId="b1" method="qr_scan" />);
    const button = await screen.findByRole("button", { name: START });
    expect(h.confirmArrival).not.toHaveBeenCalled();

    await userEvent.setup().click(button);
    expect(h.confirmArrival).toHaveBeenCalledWith("b1", "0007", "t-0007");
    expect(await screen.findByText("You're checked in")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "See order #0007" }),
    ).toHaveAttribute("href", "/order/b1/0007?t=t-0007");
  });

  it("lists several waiting orders and leaves out the finished ones", async () => {
    ["0001", "0002", "0003", "0004", "0005"].forEach((n) => save(n));
    statuses({
      "0001": "pending",
      "0002": "pending",
      "0003": "completed",
      "0004": "cancelled",
      "0005": "preparing",
    });
    render(<ArriveCheckIn boothId="b1" method="qr_scan" />);
    expect(
      await screen.findByText("Which order are you here for?"),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: START })).toHaveLength(2);
    expect(screen.queryByText("#0003")).not.toBeInTheDocument();
  });

  it("says an order under way has started", async () => {
    save("0007");
    statuses({ "0007": "confirmed" });
    render(<ArriveCheckIn boothId="b1" method="qr_scan" />);
    expect(
      await screen.findByText("Your order has started"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: START })).toBeNull();
  });

  it("words an unverified payment for the scan", async () => {
    save("0007");
    statuses({ "0007": "pending" });
    h.confirmArrival.mockResolvedValue({
      success: false,
      error: ARRIVAL_AFTER_PAYMENT,
    });
    render(<ArriveCheckIn boothId="b1" method="qr_scan" />);
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: START }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Scan the code again after that.");
    expect(alert).not.toHaveTextContent("I'm here");
  });

  it("sends an unnumbered order to payment", async () => {
    save(undefined, "pay-token");
    render(<ArriveCheckIn boothId="b1" method="qr_scan" />);
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "Go to payment" }));
    expect(h.goToPay).toHaveBeenCalledWith("b1", "pay-token");
  });

  it("still asks for payment and offers a retry beside a started order", async () => {
    save("0007");
    save("0008");
    save(undefined, "pay-token");
    statuses({ "0007": "preparing" });
    render(<ArriveCheckIn boothId="b1" method="qr_scan" />);
    expect(
      await screen.findByText("Your order has started"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Go to payment" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });

  it("keeps them beside the waiting list and after a check-in", async () => {
    save("0007");
    save("0008");
    save(undefined, "pay-token");
    statuses({ "0007": "pending" });
    render(<ArriveCheckIn boothId="b1" method="qr_scan" />);
    const start = await screen.findByRole("button", { name: START });
    expect(screen.getByText("Could not check one order")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Go to payment" }),
    ).toBeInTheDocument();

    await userEvent.setup().click(start);
    expect(await screen.findByText("You're checked in")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Go to payment" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });

  it.each([
    ["qr_scan", /they can check you in/i],
    ["tap", /ask the staff for help/i],
    ["unknown", /ask the staff for help/i],
  ] as const)(
    "does not offer to start an old waiting order on a %s booth",
    async (method, text) => {
      const now = Date.now();
      const clock = vi
        .spyOn(Date, "now")
        .mockReturnValue(now - 3 * 24 * 60 * 60_000);
      save("0007");
      clock.mockRestore();
      statuses({ "0007": "pending" });
      render(<ArriveCheckIn boothId="b1" method={method} />);
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: START })).toBeNull();
    },
  );

  it("says a ready order is ready to collect", async () => {
    save("0007");
    statuses({ "0007": "ready" });
    render(<ArriveCheckIn boothId="b1" method="qr_scan" />);
    expect(
      await screen.findByText("Your order is ready to collect"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/nothing else to do/i)).toBeNull();
    expect(
      screen.getByRole("link", { name: "See order #0007" }),
    ).toBeInTheDocument();
  });

  it("lists an order a retry can read after a check-in", async () => {
    save("0007");
    save("0008");
    statuses({ "0007": "pending" });
    render(<ArriveCheckIn boothId="b1" method="qr_scan" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: START }));
    expect(await screen.findByText("You're checked in")).toBeInTheDocument();

    statuses({ "0007": "preparing", "0008": "pending" });
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("button", { name: /start order #0008/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("You're checked in")).toBeInTheDocument();
    // Reported once, at the top, and not again as under way.
    expect(screen.queryByText("Your order has started")).toBeNull();
  });

  it("shows every state together, before and after a check-in", async () => {
    ["0001", "0002", "0003"].forEach((n) => save(n));
    save(undefined, "pay-token");
    statuses({ "0001": "pending", "0002": "ready" });
    render(<ArriveCheckIn boothId="b1" method="qr_scan" />);
    const start = await screen.findByRole("button", { name: START });
    const others = () => {
      expect(
        screen.getByText("Your order is ready to collect"),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Go to payment" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Try again" }),
      ).toBeInTheDocument();
      expect(screen.queryByText("No order waiting on this phone")).toBeNull();
    };
    others();

    await userEvent.setup().click(start);
    expect(await screen.findByText("You're checked in")).toBeInTheDocument();
    others();
    expect(screen.queryByRole("button", { name: START })).toBeNull();
  });

  it("ignores an old entry that cannot be read", async () => {
    const clock = vi
      .spyOn(Date, "now")
      .mockReturnValue(Date.now() - 3 * 24 * 60 * 60_000);
    save("0007");
    clock.mockRestore();
    statuses({});
    render(<ArriveCheckIn boothId="b1" method="qr_scan" />);
    expect(
      await screen.findByText("No order waiting on this phone"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("offers a retry when an order cannot be read", async () => {
    save("0007");
    h.pollOrder.mockRejectedValueOnce(new Error("offline"));
    render(<ArriveCheckIn boothId="b1" method="qr_scan" />);
    const retry = await screen.findByRole("button", { name: "Try again" });
    statuses({ "0007": "pending" });
    await userEvent.setup().click(retry);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: START })).toBeInTheDocument(),
    );
  });
});
