// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReceiptEmail } from "./receipt-email";
import { RECEIPT_COPY } from "./order-status-copy";

// A vi.fn that returns a rejected promise has vitest record a derived promise
// and report it as an unhandled rejection, so rejection goes through a plain
// wrapper that never reaches the mock.
const { receiptMock, rejection } = vi.hoisted(() => ({
  receiptMock: vi.fn(),
  rejection: { error: null as Error | null },
}));
vi.mock("./email-actions", () => ({
  emailReceipt: (input: unknown) =>
    rejection.error ? Promise.reject(rejection.error) : receiptMock(input),
}));

beforeEach(() => {
  receiptMock.mockReset();
  rejection.error = null;
});

async function setup() {
  render(<ReceiptEmail boothId="b1" orderNumber="7" token="tok" />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: RECEIPT_COPY.open }));
  return user;
}

describe("ReceiptEmail", () => {
  it("starts collapsed with one button and no input", () => {
    render(<ReceiptEmail boothId="b1" orderNumber="7" token="tok" />);
    expect(
      screen.getByRole("button", { name: RECEIPT_COPY.open }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  });

  it("expands to a focused labelled input with the consent line", async () => {
    await setup();
    const input = screen.getByLabelText("Email");
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("type", "email");
    expect(input).toHaveAttribute("autocomplete", "email");
    expect(screen.getByText(RECEIPT_COPY.consent)).toBeInTheDocument();
  });

  it("does not take focus on first load", () => {
    render(<ReceiptEmail boothId="b1" orderNumber="7" token="tok" />);
    expect(document.body).toHaveFocus();
  });

  it("closes the form, clears it and returns focus", async () => {
    const user = await setup();
    await user.type(screen.getByLabelText("Email"), "nope");
    await user.click(screen.getByRole("button", { name: RECEIPT_COPY.submit }));
    await user.click(screen.getByRole("button", { name: RECEIPT_COPY.close }));
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
    const open = screen.getByRole("button", { name: RECEIPT_COPY.open });
    expect(open).toHaveFocus();
    await user.click(open);
    expect(screen.getByLabelText("Email")).toHaveValue("");
    expect(receiptMock).not.toHaveBeenCalled();
  });

  it("blocks an invalid address without calling the server", async () => {
    const user = await setup();
    await user.type(screen.getByLabelText("Email"), "nope");
    await user.click(screen.getByRole("button", { name: RECEIPT_COPY.submit }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Check the email address.",
    );
    expect(
      screen.getByLabelText("Email").getAttribute("aria-describedby"),
    ).toContain(screen.getByRole("alert").id);
    expect(receiptMock).not.toHaveBeenCalled();
  });

  it("sends the receipt, confirms, and reopens an empty form", async () => {
    receiptMock.mockResolvedValue({ ok: true });
    const user = await setup();
    await user.type(screen.getByLabelText("Email"), "a@b.com");
    await user.click(screen.getByRole("button", { name: RECEIPT_COPY.submit }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Receipt sent. Check your inbox.",
      ),
    );
    expect(receiptMock).toHaveBeenCalledWith({
      boothId: "b1",
      orderNumber: "7",
      token: "tok",
      email: "a@b.com",
    });
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: RECEIPT_COPY.another }),
    );
    expect(screen.getByLabelText("Email")).toHaveValue("");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it.each([
    ["invalid_email", "Check the email address."],
    ["not_found", "This order can't take a receipt any more."],
    ["rate_limited", "Too many tries. Wait a minute and try again."],
    ["unavailable", "Receipts can't be sent right now."],
  ])("maps the %s server error", async (error, text) => {
    receiptMock.mockResolvedValue({ ok: false, error });
    const user = await setup();
    await user.type(screen.getByLabelText("Email"), "a@b.com");
    await user.click(screen.getByRole("button", { name: RECEIPT_COPY.submit }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(text),
    );
  });

  it("shows unavailable when the action itself rejects", async () => {
    rejection.error = new Error("network");
    const user = await setup();
    await user.type(screen.getByLabelText("Email"), "a@b.com");
    await user.click(screen.getByRole("button", { name: RECEIPT_COPY.submit }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Receipts can't be sent right now.",
      ),
    );
  });

  it("disables the form while sending", async () => {
    let resolve: (v: { ok: true }) => void = () => {};
    receiptMock.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const user = await setup();
    await user.type(screen.getByLabelText("Email"), "a@b.com");
    await user.click(screen.getByRole("button", { name: RECEIPT_COPY.submit }));
    expect(
      screen.getByRole("button", { name: RECEIPT_COPY.busy }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: RECEIPT_COPY.close }),
    ).toBeDisabled();
    resolve({ ok: true });
    await waitFor(() =>
      expect(screen.getByRole("status")).not.toBeEmptyDOMElement(),
    );
  });
});
