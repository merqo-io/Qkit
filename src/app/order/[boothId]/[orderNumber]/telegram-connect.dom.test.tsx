// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { TelegramConnect } from "./telegram-connect";

const { connectStatusMock, mintMock } = vi.hoisted(() => ({
  connectStatusMock: vi.fn(),
  mintMock: vi.fn(),
}));
vi.mock("@/lib/merqo/customer-notify", () => ({
  getCustomerConnectStatus: connectStatusMock,
  mintCustomerConnectToken: mintMock,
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

beforeEach(() => {
  connectStatusMock.mockReset().mockResolvedValue(false);
  mintMock.mockReset();
});

describe("TelegramConnect", () => {
  it("shows the connected state and no connect link when merqo says connected", async () => {
    connectStatusMock.mockResolvedValue(true);

    render(await TelegramConnect(PROPS));

    expect(connectStatusMock).toHaveBeenCalledWith("v1", "qkit:o1");
    expect(screen.getByText("Connected on Telegram")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("renders the route link and disclosure without minting a token at render", async () => {
    render(await TelegramConnect(PROPS));

    expect(mintMock).not.toHaveBeenCalled();
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/order/b1/12/telegram?t=tok");
    expect(link).toHaveTextContent("Connect on Telegram");
    expect(
      screen.getByText(
        /we'll message you on telegram when your order is ready/i,
      ),
    ).toBeInTheDocument();
  });

  it("renders nothing when merqo cannot be reached", async () => {
    connectStatusMock.mockResolvedValue(null);

    expect(await TelegramConnect(PROPS)).toBeNull();
  });
});
