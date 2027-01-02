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
  claimedAt: "2026-10-11T03:00:00Z",
  amountCents: 1150,
  proofUrl: "https://x.example/p.png",
  amountMatch: true,
  warning: null,
};

function loads(check: object) {
  loadPaymentCheck.mockResolvedValue({ success: true, check });
}

function open(
  willStart = true,
  extra: { waiting?: number; followsOn?: boolean } = {},
) {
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
      {...extra}
    />,
  );
  return { onClose, onDecided };
}

const button = (name: string) => screen.getByRole("button", { name });

// Taps are ignored for a moment after the buttons change; this moves past it.
let skipped = 0;
const later = () => {
  skipped += 1000;
};
const realNow = performance.now.bind(performance);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(performance, "now").mockImplementation(() => realNow() + skipped);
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
    await user.click(button("Yes, start order"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(decidePayment).toHaveBeenCalledWith(
      "o1",
      "confirm",
      "claimed",
      review.claimedAt,
    );
    expect(onDecided).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("Payment accepted", {
      description: "Order #024 started.",
    });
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
      await screen.findByRole("button", { name: "Yes, start order" }),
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
      answers[0]({
        success: true,
        check: { state: "accepted", amountCents: 1 },
      });
    });
    expect(screen.getByText("Newer.")).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("names the yes button for a payment that will not start the order", async () => {
    open(false);
    expect(
      await screen.findByRole("button", { name: "Yes, accept payment" }),
    ).toBeInTheDocument();
  });

  it("asks a second question, with focus on it, when PayKit warns", async () => {
    const user = userEvent.setup();
    loads({ ...review, amountMatch: false, warning: "Check your bank." });
    open();
    expect(await screen.findByText("Check your bank.")).toBeInTheDocument();
    expect(screen.getByText("Check your bank app first")).toBeInTheDocument();
    await user.click(button("It arrived"));
    expect(decidePayment).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", {
        name: "Can you see this in your bank app?",
      }),
    ).toHaveFocus();
    expect(screen.getByText(/Once you accept/)).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
    later();
    await user.click(button("Go back"));
    expect(
      screen.getByRole("heading", { name: "Did this payment arrive?" }),
    ).toHaveFocus();
    later();
    await user.click(button("It arrived"));
    later();
    await user.click(button("Yes, start order"));
    await waitFor(() => expect(decidePayment).toHaveBeenCalledTimes(1));
    expect(decidePayment).toHaveBeenCalledWith(
      "o1",
      "confirm",
      "claimed",
      review.claimedAt,
    );
  });

  it("does not let a double tap on It arrived accept", async () => {
    const user = userEvent.setup();
    loads({ ...review, warning: "Check your bank." });
    open();
    await user.click(await screen.findByRole("button", { name: "It arrived" }));
    await user.click(button("Yes, start order"));
    expect(decidePayment).not.toHaveBeenCalled();
    later();
    await user.click(button("Yes, start order"));
    await waitFor(() => expect(decidePayment).toHaveBeenCalledTimes(1));
  });

  it.each([
    [true, "Order #024 started"],
    [false, "Payment accepted"],
  ])(
    "shows what happened when more are waiting (started: %s)",
    async (started, headline) => {
      const user = userEvent.setup();
      decidePayment.mockResolvedValue({ success: true, started });
      const { onClose } = open(true, { waiting: 2 });
      await user.click(
        await screen.findByRole("button", { name: "Yes, start order" }),
      );
      expect(
        await screen.findByRole("heading", { name: headline }),
      ).toHaveFocus();
      expect(screen.getByText(/from Mei Ling/)).toHaveTextContent(
        "S$11.50 from Mei Ling",
      );
      expect(button("Check next payment (2 left)")).toBeInTheDocument();
      expect(toast.success).not.toHaveBeenCalled();
      later();
      await user.click(button("Back to board"));
      expect(onClose).toHaveBeenCalledWith(true);
    },
  );

  it("declines and says what the customer can do", async () => {
    const user = userEvent.setup();
    const { onClose } = open();
    await user.click(
      await screen.findByRole("button", { name: "Not received" }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(decidePayment).toHaveBeenCalledWith(
      "o1",
      "decline",
      "claimed",
      review.claimedAt,
    );
    expect(toast.success).toHaveBeenCalledWith("Marked as not received", {
      description: "Mei Ling can pay or send a screenshot again.",
    });
  });

  it.each([
    ["Yes, start order", {}, "Payment accepted", undefined],
    [
      "Yes, start order",
      { lagging: true },
      "Payment accepted",
      "The board will update shortly.",
    ],
    [
      "Not received",
      { lagging: true },
      "Marked as not received",
      "The board will update shortly.",
    ],
    [
      "Not received",
      { cancelled: true },
      "Marked as not received",
      "This order was cancelled, so there is nothing to pay.",
    ],
  ])("words %s on an order that is %o", async (tap, extra, title, text) => {
    const user = userEvent.setup();
    decidePayment.mockResolvedValue({
      success: true,
      started: false,
      ...extra,
    });
    open();
    await user.click(await screen.findByRole("button", { name: tap }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        title,
        text && { description: text },
      ),
    );
  });

  it("keeps the queue when the next payment was already accepted", async () => {
    loads({ state: "accepted", amountCents: 1150 });
    const { onClose, onDecided } = open(true, { waiting: 1, followsOn: true });
    expect(
      await screen.findByText("This payment was already accepted."),
    ).toBeInTheDocument();
    expect(button("Check next payment (1 left)")).toBeInTheDocument();
    expect(onDecided).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    [null, "h-[216px]"],
    ["Check your bank.", "h-[170px]"],
  ])(
    "holds the screenshot's height before it loads (warning %s)",
    async (warning, height) => {
      loads({ ...review, warning });
      open();
      expect(
        await screen.findByRole("button", { name: "Enlarge screenshot" }),
      ).toHaveClass(height);
    },
  );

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
    loads({ state: "accepted", amountCents: 1150 });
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
      await screen.findByRole("button", { name: "Yes, start order" }),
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
      await screen.findByRole("button", { name: "Yes, start order" }),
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
      await screen.findByRole("button", { name: "Yes, start order" }),
    );
    expect(button("Yes, start order")).toBeDisabled();
    expect(button("Not received")).toBeDisabled();
    drop(new TypeError("Failed to fetch"));
    expect(
      await screen.findByText(
        "No connection. Check your internet and try again.",
      ),
    ).toBeInTheDocument();
    expect(button("Yes, start order")).toBeEnabled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
