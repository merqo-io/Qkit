// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { TelegramRow } from "./telegram-row";

const { readMock } = vi.hoisted(() => ({ readMock: vi.fn() }));
vi.mock("./telegram-status-actions", () => ({
  readTelegramConnected: readMock,
}));

const PROPS = {
  deepLink: "https://t.me/merqobot?start=tok123",
  boothId: "b1",
  orderNumber: "12",
  token: "tok",
};

beforeEach(() => readMock.mockReset().mockResolvedValue(false));

describe("TelegramRow", () => {
  it("shows the connect link while not connected", () => {
    render(<TelegramRow {...PROPS} initialConnected={false} />);
    expect(screen.getByRole("link")).toHaveTextContent("Connect on Telegram");
    expect(screen.queryByText("Connected on Telegram")).not.toBeInTheDocument();
  });

  it("shows the connected state without polling when already connected", () => {
    render(<TelegramRow {...PROPS} initialConnected />);
    expect(screen.getByText("Connected on Telegram")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(readMock).not.toHaveBeenCalled();
  });

  it("refreshes to connected when the customer returns to the page", async () => {
    render(<TelegramRow {...PROPS} initialConnected={false} />);
    readMock.mockResolvedValue(true);
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() =>
      expect(screen.getByText("Connected on Telegram")).toBeInTheDocument(),
    );
    expect(readMock).toHaveBeenCalledWith("b1", "12", "tok");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("stays on the connect link when the refresh is unknown", async () => {
    render(<TelegramRow {...PROPS} initialConnected={false} />);
    readMock.mockResolvedValue(null);
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(readMock).toHaveBeenCalled());
    expect(screen.getByRole("link")).toBeInTheDocument();
  });
});
