// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

const { getEarnOffer } = vi.hoisted(() => ({ getEarnOffer: vi.fn() }));
vi.mock("@/lib/loopkit/earn-offer", () => ({ getEarnOffer }));

import { EarnLink } from "./earn-link";

beforeEach(() =>
  getEarnOffer.mockReset().mockResolvedValue({ enabled: false }),
);
afterEach(() => vi.unstubAllEnvs());

const props = {
  orderId: "o1",
  vendorId: "v1",
  loopkitBaseUrl: "https://loopkit.example",
};

describe("EarnLink", () => {
  it("renders nothing and never asks LoopKit when NEXT_PUBLIC_LOOPKIT_URL is unset", async () => {
    vi.stubEnv("NEXT_PUBLIC_LOOPKIT_URL", "");
    const result = await EarnLink({ orderId: "o1", vendorId: "v1" });

    expect(result).toBeNull();
    expect(getEarnOffer).not.toHaveBeenCalled();
  });

  it("renders nothing when the vendor does not offer stamps", async () => {
    render((await EarnLink(props)) ?? <></>);

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(getEarnOffer).toHaveBeenCalledWith("v1");
  });

  it("renders the card with generic copy when only the basics are known", async () => {
    getEarnOffer.mockResolvedValue({
      enabled: true,
      program_name: "Coffee Stamps",
    });
    render((await EarnLink(props)) ?? <></>);

    expect(screen.getByText("Coffee Stamps")).toBeInTheDocument();
    expect(
      screen.getByText("Earn 1 stamp for this order."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Collect your stamp" }),
    ).toHaveAttribute("href", "https://loopkit.example/earn?order=o1");
  });

  it("falls back to a default title when the program has no name", async () => {
    getEarnOffer.mockResolvedValue({ enabled: true });
    render((await EarnLink(props)) ?? <></>);

    expect(screen.getByText("Stamp card")).toBeInTheDocument();
  });

  it("shows the goal and reward when loopkit sends them", async () => {
    getEarnOffer.mockResolvedValue({
      enabled: true,
      reward_label: "Free kopi",
      stamps_goal: 8,
      stamps_per_order: 1,
    });
    render((await EarnLink(props)) ?? <></>);

    expect(
      screen.getByText("Earn 1 stamp for this order. 8 stamps = Free kopi."),
    ).toBeInTheDocument();
  });

  it("shows a goal without a reward label and pluralises the per-order count", async () => {
    getEarnOffer.mockResolvedValue({
      enabled: true,
      stamps_goal: 10,
      stamps_per_order: 2,
    });
    render((await EarnLink(props)) ?? <></>);

    expect(
      screen.getByText(
        "Earn 2 stamps for this order. Collect 10 stamps for a reward.",
      ),
    ).toBeInTheDocument();
  });
});
