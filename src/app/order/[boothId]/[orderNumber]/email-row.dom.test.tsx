// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EmailRow } from "./email-row";
import { AlertSheet } from "./alert-sheet";
import { ALERT_COPY } from "./order-status-copy";

// A vi.fn that returns a rejected promise has vitest record a derived promise
// and report it as an unhandled rejection, so rejection goes through a plain
// wrapper that never reaches the mock.
const { subscribeMock, rejection } = vi.hoisted(() => ({
  subscribeMock: vi.fn(),
  rejection: { error: null as Error | null },
}));
vi.mock("./email-actions", () => ({
  subscribeReadyEmail: (input: unknown) =>
    rejection.error ? Promise.reject(rejection.error) : subscribeMock(input),
}));

beforeEach(() => {
  subscribeMock.mockReset();
  rejection.error = null;
});

function setup() {
  render(<EmailRow boothId="b1" orderNumber="7" token="tok" />);
  return userEvent.setup();
}

describe("EmailRow", () => {
  it("blocks an invalid address without calling the server", async () => {
    const user = setup();
    await user.type(screen.getByLabelText("Email"), "nope");
    await user.click(
      screen.getByRole("button", { name: "Email me when ready" }),
    );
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
    await user.click(
      screen.getByRole("button", { name: "Email me when ready" }),
    );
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
    ["not_found", "This order can't take an email alert any more."],
    ["unavailable", "Email alerts aren't available right now."],
  ])("maps the %s server error", async (error, text) => {
    subscribeMock.mockResolvedValue({ ok: false, error });
    const user = setup();
    await user.type(screen.getByLabelText("Email"), "a@b.com");
    await user.click(
      screen.getByRole("button", { name: "Email me when ready" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(text),
    );
  });

  it("stays usable and says unavailable when the action rejects", async () => {
    rejection.error = new Error("network");
    const user = setup();
    await user.type(screen.getByLabelText("Email"), "a@b.com");
    await user.click(
      screen.getByRole("button", { name: "Email me when ready" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Email alerts aren't available right now.",
      ),
    );
    expect(screen.getByLabelText("Email")).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Email me when ready" }),
    ).toBeEnabled();
  });

  it("disables the button while the request is in flight", async () => {
    let resolve: (v: { ok: true }) => void = () => {};
    subscribeMock.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const user = setup();
    await user.type(screen.getByLabelText("Email"), "a@b.com");
    await user.click(
      screen.getByRole("button", { name: "Email me when ready" }),
    );
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    resolve({ ok: true });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(/email you/),
    );
  });

  it("locks the row after success so it cannot be submitted twice", async () => {
    subscribeMock.mockResolvedValue({ ok: true });
    const user = setup();
    await user.type(screen.getByLabelText("Email"), "a@b.com");
    await user.click(
      screen.getByRole("button", { name: "Email me when ready" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(/email you/),
    );
    expect(screen.getByLabelText("Email")).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Email me when ready" }),
    ).toBeDisabled();
    expect(subscribeMock).toHaveBeenCalledTimes(1);
  });

  it("keeps both live regions mounted and links the input to its hints", () => {
    setup();
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    const described = screen
      .getByLabelText("Email")
      .getAttribute("aria-describedby");
    expect(described).toContain(screen.getByText(ALERT_COPY.emailConsent).id);
    expect(described).toContain(screen.getByRole("alert").id);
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
