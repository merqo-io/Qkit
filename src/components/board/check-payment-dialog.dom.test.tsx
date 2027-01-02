// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";

const { loadPaymentCheck, decidePayment } = vi.hoisted(() => ({
  loadPaymentCheck: vi.fn(),
  decidePayment: vi.fn(),
}));
vi.mock("@/app/dashboard/payment-check-actions", () => ({
  loadPaymentCheck,
  decidePayment,
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { CheckPaymentDialog } from "./check-payment-dialog";

const review = {
  state: "review",
  status: "claimed",
  amountCents: 1150,
  proofUrl: "https://x.example/p.png",
  amountMatch: true,
  warning: null,
};

function loads(check: object) {
  loadPaymentCheck.mockResolvedValue({ success: true, check });
}

function open(willStart = true) {
  const onClose = vi.fn();
  const onDecided = vi.fn();
  render(
    <CheckPaymentDialog
      orderId="o1"
      number="024"
      customerName="Mei Ling"
      willStart={willStart}
      onClose={onClose}
      onDecided={onDecided}
    />,
  );
  return { onClose, onDecided };
}

const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.resetAllMocks();
  loads(review);
  decidePayment.mockResolvedValue({ success: true, started: true });
});

describe("CheckPaymentDialog", () => {
  it("accepts in one tap and closes", async () => {
    const user = userEvent.setup();
    const { onClose, onDecided } = open();
    expect(
      await screen.findByText("Amount found in the screenshot"),
    ).toBeInTheDocument();
    expect(screen.getByRole("img")).toHaveAttribute(
      "referrerpolicy",
      "no-referrer",
    );
    await user.click(button("Enlarge screenshot"));
    expect(button("Shrink screenshot")).toBeInTheDocument();
    await user.click(button("Accept and start order"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(decidePayment).toHaveBeenCalledWith("o1", "confirm", "claimed");
    expect(onDecided).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith(
      "Payment accepted. Order started.",
    );
  });

  it("does not claim a start the order did not get", async () => {
    const user = userEvent.setup();
    decidePayment.mockResolvedValue({ success: true, started: false });
    open();
    await user.click(
      await screen.findByRole("button", { name: "Accept and start order" }),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Payment accepted."),
    );
  });

  it("stays open with the refund message, with nothing left to retry", async () => {
    const user = userEvent.setup();
    decidePayment.mockResolvedValue({
      success: true,
      started: false,
      refund: "Refund the customer.",
    });
    const { onClose, onDecided } = open();
    await user.click(
      await screen.findByRole("button", { name: "Accept and start order" }),
    );
    expect(await screen.findByText("Refund the customer.")).toBeInTheDocument();
    expect(onDecided).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: /Accept|Try again/ }),
    ).toBeNull();
  });

  it("keeps the newer answer when two loads resolve out of order", async () => {
    const answers: Array<(value: object) => void> = [];
    loadPaymentCheck.mockImplementation(
      () => new Promise((resolve) => answers.push(resolve)),
    );
    const popup = (orderId: string) => (
      <CheckPaymentDialog
        orderId={orderId}
        number="024"
        customerName="Mei Ling"
        willStart
        onClose={vi.fn()}
      />
    );
    const view = render(popup("o1"));
    view.rerender(popup("o2"));
    expect(answers).toHaveLength(2);
    await act(async () => {
      answers[1]({ success: true, check: { ...review, warning: "Newer." } });
    });
    await act(async () => {
      answers[0]({ success: true, check: { ...review, warning: "Older." } });
    });
    expect(screen.getByText("Newer.")).toBeInTheDocument();
    expect(screen.queryByText("Older.")).toBeNull();
  });

  it("says Accept payment when accepting will not start the order", async () => {
    open(false);
    expect(
      await screen.findByRole("button", { name: "Accept payment" }),
    ).toBeInTheDocument();
  });

  it("needs a second tap when PayKit warns", async () => {
    const user = userEvent.setup();
    loads({ ...review, amountMatch: false, warning: "Check your bank." });
    open();
    expect(await screen.findByText("Check your bank.")).toBeInTheDocument();
    await user.click(button("Accept anyway"));
    expect(decidePayment).not.toHaveBeenCalled();
    expect(screen.getByText("Accepting can't be undone")).toBeInTheDocument();
    await user.click(button("Go back"));
    await user.click(button("Accept anyway"));
    await user.click(button("Yes, accept payment"));
    await waitFor(() => expect(decidePayment).toHaveBeenCalledTimes(1));
  });

  it("declines and says the customer can try again", async () => {
    const user = userEvent.setup();
    const { onClose } = open();
    await user.click(
      await screen.findByRole("button", { name: "Not received" }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(decidePayment).toHaveBeenCalledWith("o1", "decline", "claimed");
    expect(toast.success).toHaveBeenCalledWith(
      "Marked as not received. The customer can try again.",
    );
  });

  it("offers no decline on an unpaid payment with no screenshot", async () => {
    loads({ ...review, status: "pending", proofUrl: null, amountMatch: null });
    open();
    expect(
      await screen.findByText("There is no screenshot for this payment."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Not received" })).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("closes with a toast when the payment is already accepted", async () => {
    loads({ state: "accepted" });
    const { onClose, onDecided } = open();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onDecided).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith(
      "This payment was already accepted.",
    );
  });

  it("offers Try again and PayKit when loading fails", async () => {
    const user = userEvent.setup();
    loadPaymentCheck.mockResolvedValueOnce({
      success: false,
      error: "Could not reach PayKit. Try again.",
    });
    open();
    expect(
      await screen.findByText("Could not reach PayKit. Try again."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Open in PayKit" }),
    ).toHaveAttribute("target", "_blank");
    await user.click(button("Try again"));
    expect(
      await screen.findByRole("button", { name: "Accept and start order" }),
    ).toBeInTheDocument();
  });

  it("offers Reload when the screenshot fails", async () => {
    const user = userEvent.setup();
    open();
    fireEvent.error(await screen.findByRole("img"));
    await user.click(button("Reload"));
    await waitFor(() => expect(loadPaymentCheck).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("img")).toBeInTheDocument();
  });

  it("reloads and says so when the payment changed", async () => {
    const user = userEvent.setup();
    decidePayment.mockResolvedValue({
      success: false,
      error: "The payment changed. Check it again.",
      changed: true,
    });
    const { onClose, onDecided } = open();
    await user.click(
      await screen.findByRole("button", { name: "Accept and start order" }),
    );
    expect(
      await screen.findByText("The payment changed. Check it again."),
    ).toBeInTheDocument();
    await waitFor(() => expect(loadPaymentCheck).toHaveBeenCalledTimes(2));
    expect(onDecided).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("disables the buttons while saving and recovers when offline", async () => {
    const user = userEvent.setup();
    let drop: (error: Error) => void = () => {};
    decidePayment.mockReturnValue(
      new Promise((_resolve, reject) => {
        drop = reject;
      }),
    );
    const { onClose } = open();
    await user.click(
      await screen.findByRole("button", { name: "Accept and start order" }),
    );
    expect(button("Accept and start order")).toBeDisabled();
    expect(button("Not received")).toBeDisabled();
    drop(new TypeError("Failed to fetch"));
    expect(
      await screen.findByText(
        "No connection. Check your internet and try again.",
      ),
    ).toBeInTheDocument();
    expect(button("Accept and start order")).toBeEnabled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
