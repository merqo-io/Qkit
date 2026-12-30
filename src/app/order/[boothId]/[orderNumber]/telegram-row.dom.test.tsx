// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { TelegramRow } from "./telegram-row";

const { readMock, failNext, refreshMock, router } = vi.hoisted(() => {
  const refresh = vi.fn();
  return {
    readMock: vi.fn(),
    failNext: { on: false },
    refreshMock: refresh,
    router: { refresh },
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("./telegram-status-actions", () => ({
  readTelegramConnected: (...args: unknown[]) => {
    const tracked = readMock(...args);
    return failNext.on ? Promise.reject(new Error("down")) : tracked;
  },
}));

const PROPS = {
  boothId: "b1",
  orderNumber: "12",
  token: "tok",
};

beforeEach(() => {
  failNext.on = false;
  refreshMock.mockReset();
  readMock.mockReset().mockResolvedValue(false);
});

describe("TelegramRow", () => {
  it("shows a connect link that opens in a new tab while not connected", () => {
    render(<TelegramRow {...PROPS} initialConnected={false} />);
    const link = screen.getByRole("link", {
      name: "Connect on Telegram (opens in a new tab)",
    });
    expect(link).toHaveTextContent("Connect");
    expect(link).toHaveAttribute("href", "/order/b1/12/telegram?t=tok");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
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
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("skips a refresh while one is still in flight", async () => {
    let resolve: (v: boolean) => void = () => {};
    readMock.mockReturnValue(
      new Promise<boolean>((r) => {
        resolve = r;
      }),
    );
    render(<TelegramRow {...PROPS} initialConnected={false} />);
    act(() => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("focus"));
    });
    expect(readMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve(false);
    });
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(readMock).toHaveBeenCalledTimes(2);
  });

  it("stops asking after the cap, including on focus", async () => {
    render(<TelegramRow {...PROPS} initialConnected={false} />);
    for (let i = 0; i < 60; i += 1) {
      await act(async () => {
        window.dispatchEvent(new Event("focus"));
      });
    }
    expect(readMock).toHaveBeenCalledTimes(50);
  });

  it("ignores a rejected refresh", async () => {
    render(<TelegramRow {...PROPS} initialConnected={false} />);
    failNext.on = true;
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(readMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link")).toBeInTheDocument();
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
