// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";

const { connectTelegram, disconnectTelegram, refresh } = vi.hoisted(() => ({
  connectTelegram: vi.fn(),
  disconnectTelegram: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("./telegram-actions", () => ({ connectTelegram, disconnectTelegram }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

import { TelegramCard } from "./telegram-card";

beforeEach(() => vi.clearAllMocks());

describe("TelegramCard", () => {
  it("connects with a QR and an Open Telegram link, then checks", async () => {
    connectTelegram.mockResolvedValue({
      success: true,
      deepLink: "https://t.me/bot?start=t",
      qrSvgMarkup: "<svg/>",
    });
    render(<TelegramCard linkStatus="unlinked" />);

    await userEvent.click(
      screen.getByRole("button", { name: "Connect Telegram" }),
    );

    expect(
      await screen.findByRole("link", { name: "Open Telegram" }),
    ).toHaveAttribute("href", "https://t.me/bot?start=t");
    expect(screen.getByAltText("Telegram connect QR code")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Check connection" }),
    );
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("shows the server's reason when a link is refused", async () => {
    connectTelegram.mockResolvedValue({ success: false, error: "Too many." });
    render(<TelegramCard linkStatus="unlinked" />);

    await userEvent.click(
      screen.getByRole("button", { name: "Connect Telegram" }),
    );

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Too many."));
  });

  it("asks before disconnecting", async () => {
    disconnectTelegram.mockResolvedValue({ success: true });
    render(<TelegramCard linkStatus="linked" />);

    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(disconnectTelegram).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        /New-order alerts and warnings about payments on cancelled orders stop/,
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(disconnectTelegram).toHaveBeenCalledOnce();
  });

  it("offers a re-check, not Connect, when the status is unknown", async () => {
    render(<TelegramCard linkStatus="unknown" />);

    expect(
      screen.getByText("Could not check whether Telegram is connected."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Connect Telegram" }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(refresh).toHaveBeenCalledOnce();
  });
});
