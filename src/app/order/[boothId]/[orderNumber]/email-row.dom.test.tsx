// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EmailRow } from "./email-row";
import { AlertSheet } from "./alert-sheet";
import { ALERT_COPY } from "./order-status-copy";

const { subscribeMock } = vi.hoisted(() => ({ subscribeMock: vi.fn() }));
vi.mock("./email-actions", () => ({ subscribeReadyEmail: subscribeMock }));

beforeEach(() => subscribeMock.mockReset());

function setup() {
  render(<EmailRow boothId="b1" orderNumber="7" token="tok" />);
  return userEvent.setup();
}

describe("EmailRow", () => {
  it("blocks an invalid address without calling the server", async () => {
    const user = setup();
    await user.type(screen.getByLabelText("Email"), "nope");
    await user.click(screen.getByRole("button", { name: "Email me" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Check the email address.",
    );
    expect(subscribeMock).not.toHaveBeenCalled();
  });

  it("shows the consent line and a success message", async () => {
    subscribeMock.mockResolvedValue({ ok: true });
    const user = setup();
    expect(screen.getByText(ALERT_COPY.emailConsent)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Email"), "a@b.com");
    await user.click(screen.getByRole("button", { name: "Email me" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "We'll email you when it's ready.",
      ),
    );
    expect(subscribeMock).toHaveBeenCalledWith({
      boothId: "b1",
      orderNumber: "7",
      token: "tok",
      email: "a@b.com",
    });
  });

  it.each([
    ["invalid_email", "Check the email address."],
    ["not_found", "We couldn't find this order."],
    [
      "unavailable",
      "Email alerts aren't available right now. Try again later.",
    ],
  ])("maps the %s server error", async (error, text) => {
    subscribeMock.mockResolvedValue({ ok: false, error });
    const user = setup();
    await user.type(screen.getByLabelText("Email"), "a@b.com");
    await user.click(screen.getByRole("button", { name: "Email me" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(text),
    );
  });
});

describe("AlertSheet email row", () => {
  const props = {
    armed: false,
    permission: null,
    requesting: false,
    onEnable: () => {},
  };

  const order = { boothId: "b1", orderNumber: "7", token: "tok" };

  it("shows the Email row when email is available", async () => {
    const user = userEvent.setup();
    render(<AlertSheet {...props} email={{ available: true, ...order }} />);
    await user.click(screen.getByRole("button", { name: /alert me/i }));
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
  });

  it("hides the Email row when email is unavailable", async () => {
    const user = userEvent.setup();
    render(<AlertSheet {...props} email={{ available: false, ...order }} />);
    await user.click(screen.getByRole("button", { name: /alert me/i }));
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  });
});
