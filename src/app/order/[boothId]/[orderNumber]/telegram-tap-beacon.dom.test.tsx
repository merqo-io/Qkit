// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { StrictMode } from "react";
import { TelegramTapBeacon } from "./telegram-tap-beacon";

const { recordReadyTap } = vi.hoisted(() => ({
  recordReadyTap: vi.fn(),
}));
vi.mock("./tap-actions", () => ({ recordReadyTap }));

beforeEach(() => {
  recordReadyTap.mockReset().mockResolvedValue({ success: true });
  window.history.replaceState(null, "", "/order/b/12?t=tok&src=tg");
});
afterEach(() => window.history.replaceState(null, "", "/"));

describe("TelegramTapBeacon", () => {
  it("records one tap even under StrictMode double effects", () => {
    render(
      <StrictMode>
        <TelegramTapBeacon boothId="b" orderNumber="12" token="tok" />
      </StrictMode>,
    );
    expect(recordReadyTap).toHaveBeenCalledTimes(1);
    expect(recordReadyTap).toHaveBeenCalledWith("b", "12", "tok");
  });

  it("strips src=tg and keeps the token so a reload does not recount", () => {
    render(<TelegramTapBeacon boothId="b" orderNumber="12" token="tok" />);
    expect(window.location.search).toBe("?t=tok");
  });

  it("swallows a failed tap call", async () => {
    recordReadyTap.mockRejectedValue(new Error("down"));
    expect(() =>
      render(<TelegramTapBeacon boothId="b" orderNumber="12" token="tok" />),
    ).not.toThrow();
  });
});
