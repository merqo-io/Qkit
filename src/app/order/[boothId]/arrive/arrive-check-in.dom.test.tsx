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
