// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { TelegramConnect } from "./telegram-connect";

const { mintCustomerConnectTokenMock, connectStatusMock } = vi.hoisted(() => ({
  connectStatusMock: vi.fn(),
  mintCustomerConnectTokenMock: vi.fn(),
}));
vi.mock("@/lib/merqo/customer-notify", () => ({
  mintCustomerConnectToken: mintCustomerConnectTokenMock,
  getCustomerConnectStatus: connectStatusMock,
}));

vi.mock("./telegram-status-actions", () => ({
  readTelegramConnected: vi.fn(),
}));

const PROPS = {
  orderId: "o1",
  vendorId: "v1",
  boothId: "b1",
  orderNumber: "12",
  token: "tok",
};

afterEach(() => vi.restoreAllMocks());
beforeEach(() => connectStatusMock.mockResolvedValue(false));

describe("TelegramConnect connected state", () => {
  it("shows the connected state and no connect link when merqo says connected", async () => {
    mintCustomerConnectTokenMock.mockResolvedValue({
      token: "tok123",
      deep_link: "https://t.me/merqobot?start=tok123",
    });
    connectStatusMock.mockResolvedValue(true);

    render(await TelegramConnect(PROPS));

    expect(connectStatusMock).toHaveBeenCalledWith("v1", "qkit:o1");
    expect(screen.getByText("Connected on Telegram")).toBeInTheDocument();
    expect(
      screen.getByText("We'll message you when it's ready."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("keeps the connect link when the status lookup fails", async () => {
    mintCustomerConnectTokenMock.mockResolvedValue({
      token: "tok123",
      deep_link: "https://t.me/merqobot?start=tok123",
    });
    connectStatusMock.mockResolvedValue(null);

    render(await TelegramConnect(PROPS));

    expect(await screen.findByRole("link")).toBeInTheDocument();
    expect(screen.queryByText("Connected on Telegram")).not.toBeInTheDocument();
  });
});

describe("TelegramConnect", () => {
  it("renders the link + one-line disclosure on a successful token mint", async () => {
    mintCustomerConnectTokenMock.mockResolvedValue({
      token: "tok123",
      deep_link: "https://t.me/merqobot?start=tok123",
    });

    render(await TelegramConnect(PROPS));

    expect(mintCustomerConnectTokenMock).toHaveBeenCalledWith(
      "v1",
      "QKit",
      "qkit:o1",
    );
    const link = await screen.findByRole("link");
    expect(link).toHaveAttribute("href", "https://t.me/merqobot?start=tok123");
    expect(link).toHaveTextContent("Connect on Telegram");
    expect(screen.getByText("Via the Merqo bot")).toBeInTheDocument();
    expect(
      screen.getByText(
        /we'll message you on telegram when your order is ready/i,
      ),
    ).toBeInTheDocument();
  });

  it("renders nothing for a deep link with an unsafe scheme", async () => {
    mintCustomerConnectTokenMock.mockResolvedValue({
      token: "tok123",
      deep_link: "javascript:alert(1)",
    });

    render(await TelegramConnect(PROPS));

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("renders nothing when mintCustomerConnectToken returns null", async () => {
    mintCustomerConnectTokenMock.mockResolvedValue(null);

    render(await TelegramConnect(PROPS));

    await waitFor(() =>
      expect(screen.queryByRole("link")).not.toBeInTheDocument(),
    );
  });
});
