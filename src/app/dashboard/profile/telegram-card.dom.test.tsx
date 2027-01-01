// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";

const { connectTelegram, disconnectTelegram, sendTestTelegram, refresh } =
  vi.hoisted(() => ({
    sendTestTelegram: vi.fn(),
    connectTelegram: vi.fn(),
    disconnectTelegram: vi.fn(),
    refresh: vi.fn(),
  }));
vi.mock("./telegram-actions", () => ({
  connectTelegram,
  disconnectTelegram,
  sendTestTelegram,
}));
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

describe("TelegramCard send test", () => {
  const sendButton = () => screen.getByRole("button", { name: "Send test" });
  const tap = (target: Element) =>
    userEvent.pointer({ keys: "[TouchA]", target });

  it.each(["unlinked", "unknown"] as const)(
    "has no test button when %s",
    (linkStatus) => {
      render(<TelegramCard linkStatus={linkStatus} />);
      expect(
        screen.queryByRole("button", { name: "Send test" }),
      ).not.toBeInTheDocument();
    },
  );

  it("shows pending, then that the message was sent", async () => {
    let finish!: (value: unknown) => void;
    sendTestTelegram.mockReturnValue(new Promise((done) => (finish = done)));
    render(<TelegramCard linkStatus="linked" />);

    await tap(sendButton());

    expect(screen.getByRole("button", { name: "Sending…" })).toBeDisabled();
    await act(async () => {
      finish({ success: true, result: "sent" });
    });
    expect(
      await screen.findByText("Test message sent. Check Telegram."),
    ).toHaveAttribute("role", "status");
    expect(sendButton()).toBeEnabled();
    expect(sendTestTelegram).toHaveBeenCalledExactlyOnceWith();
  });

  it.each([
    [
      { success: true, result: "not_linked" },
      "Telegram is not connected, so no test message was sent.",
    ],
    [
      { success: true, result: "failed" },
      "Could not confirm the test message was sent. Check Telegram before trying again.",
    ],
    [
      {
        success: false,
        error: "Too many test messages. Try again in an hour.",
      },
      "Too many test messages. Try again in an hour.",
    ],
  ])("reports %o", async (answer, text) => {
    sendTestTelegram.mockResolvedValue(answer);
    render(<TelegramCard linkStatus="linked" />);
    await tap(sendButton());
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("does not claim a send when the request is lost", async () => {
    sendTestTelegram.mockRejectedValue(new Error("offline"));
    render(<TelegramCard linkStatus="linked" />);
    await tap(sendButton());
    expect(
      await screen.findByText(/Could not confirm the test message/),
    ).toBeInTheDocument();
  });

  it("re-reads the status on not_linked and keeps the message", async () => {
    sendTestTelegram.mockResolvedValue({
      success: true,
      result: "not_linked",
    });
    const { rerender } = render(<TelegramCard linkStatus="linked" />);
    await tap(sendButton());
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());

    rerender(<TelegramCard linkStatus="unlinked" />);

    expect(
      screen.getByText(
        "Telegram is not connected, so no test message was sent.",
      ),
    ).toHaveAttribute("role", "status");
  });

  it("leaves the status alone after a sent message", async () => {
    sendTestTelegram.mockResolvedValue({ success: true, result: "sent" });
    render(<TelegramCard linkStatus="linked" />);
    await tap(sendButton());
    await screen.findByText("Test message sent. Check Telegram.");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("forgets the result on disconnect", async () => {
    sendTestTelegram.mockResolvedValue({ success: true, result: "sent" });
    disconnectTelegram.mockResolvedValue({ success: true });
    render(<TelegramCard linkStatus="linked" />);
    await tap(sendButton());
    await screen.findByText("Test message sent. Check Telegram.");

    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    await waitFor(() =>
      expect(
        screen.queryByText("Test message sent. Check Telegram."),
      ).not.toBeInTheDocument(),
    );
  });
});
