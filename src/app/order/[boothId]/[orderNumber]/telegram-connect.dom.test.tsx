// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TelegramConnect } from "./telegram-connect";

vi.mock("next/navigation", () => {
  const router = { refresh: vi.fn() };
  return { useRouter: () => router };
});
vi.mock("./telegram-status-actions", () => ({
  readTelegramConnected: vi.fn(),
}));

const PROPS = {
  boothId: "b1",
  orderNumber: "12",
  token: "tok",
};

describe("TelegramConnect", () => {
  it("shows the connected state and no connect link when connected", () => {
    render(<TelegramConnect {...PROPS} connected />);

    expect(screen.getByText("Connected on Telegram")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("renders the route link and disclosure when not connected", () => {
    render(<TelegramConnect {...PROPS} connected={false} />);

    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/order/b1/12/telegram?t=tok");
    expect(link).toHaveAccessibleName(
      "Connect on Telegram (opens in a new tab)",
    );
    expect(
      screen.getByText(
        /we'll message you on telegram when your order is ready/i,
      ),
    ).toBeInTheDocument();
  });
});
