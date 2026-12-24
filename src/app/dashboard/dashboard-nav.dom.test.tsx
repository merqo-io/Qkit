// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DashboardNav } from "./dashboard-nav";
import type { ActionResult } from "@/lib/action-result";

const mocks = vi.hoisted(() => {
  const state = { pathname: "/dashboard" };
  return {
    state,
    submitFeedback: vi.fn<() => Promise<ActionResult>>(async () => ({
      success: true,
    })),
    submitSupportMessage: vi.fn<() => Promise<ActionResult>>(async () => ({
      success: true,
    })),
  };
});

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.state.pathname,
}));
vi.mock("@/app/actions/feedback", () => ({
  submitFeedback: mocks.submitFeedback,
}));
vi.mock("@/app/actions/support", () => ({
  submitSupportMessage: mocks.submitSupportMessage,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.pathname = "/dashboard";
  mocks.submitFeedback.mockResolvedValue({ success: true });
  mocks.submitSupportMessage.mockResolvedValue({ success: true });
});

// Decorations follow the calendar, so the clock is pinned: ORDINARY_DAY by
// default, CHRISTMAS_DAY where a run is wanted.
const ORDINARY_DAY = new Date("2027-04-15T04:00:00Z");
const CHRISTMAS_DAY = new Date("2026-12-10T04:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(ORDINARY_DAY);
});

afterEach(() => {
  vi.useRealTimers();
});

const baseProps = {
  signOut: vi.fn(async () => {}),
  accountLabel: "Kopi Corner",
  avatarUrl: null,
  tier: "free" as const,
};

describe("DashboardNav", () => {
  it("renders Orders, Booths, Codes, and Insights as inline nav links in that order, with no Plan link", () => {
    render(<DashboardNav {...baseProps} />);
    expect(screen.getByRole("link", { name: "Orders" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
    expect(screen.getByRole("link", { name: "Booths" })).toHaveAttribute(
      "href",
      "/dashboard/booths",
    );
    expect(screen.getByRole("link", { name: "Codes" })).toHaveAttribute(
      "href",
      "/dashboard/discounts",
    );
    expect(screen.getByRole("link", { name: "Insights" })).toHaveAttribute(
      "href",
      "/dashboard/insights",
    );
    expect(
      ["Orders", "Booths", "Codes", "Insights"].map(
        (name) => screen.getByRole("link", { name }).textContent,
      ),
    ).toEqual(["Orders", "Booths", "Codes", "Insights"]);
    expect(screen.queryByRole("link", { name: "History" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Stats" })).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Plan" }),
    ).not.toBeInTheDocument();
  });

  it("account menu has Switch products, Profile, Settings, Plan, Get help, Feedback, User guide, Theme, Text size (in that order), then Sign out", async () => {
    const user = userEvent.setup();
    render(<DashboardNav {...baseProps} />);
    const accountButton = screen.getByRole("button", {
      name: /account menu/i,
    });
    await user.click(accountButton);

    const menuItems = screen.getAllByRole("menuitem");
    expect(menuItems.map((item) => item.textContent)).toEqual([
      "Switch products",
      "Profile",
      "Settings",
      "Plan · Free",
      "Get help",
      "Feedback",
      "User guide",
      "Theme · System",
      "Text size · 100%",
      "Sign out",
    ]);
    expect(screen.getByText("Preferences")).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "User guide" }),
    ).toHaveAttribute("href", "/dashboard/help");
    expect(
      screen.getByRole("menuitem", { name: "User guide" }).querySelector("svg"),
    ).not.toBeNull();
    expect(screen.getByRole("menuitem", { name: "Settings" })).toHaveAttribute(
      "href",
      "/dashboard/settings",
    );
    expect(screen.getByRole("menuitem", { name: /^Plan/ })).toHaveAttribute(
      "href",
      "/dashboard/plan",
    );
  });

  it("shows the vendor's real stall name as the account subtitle, not a generic label", async () => {
    const user = userEvent.setup();
    render(<DashboardNav {...baseProps} />);

    expect(screen.getAllByText("Kopi Corner").length).toBeGreaterThan(0);
    expect(screen.queryByText("Vendor account")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /account menu/i }));
    expect(screen.getAllByText("Kopi Corner").length).toBeGreaterThan(1);
  });

  it("shows the label it is given verbatim, with no local fallback text", () => {
    render(<DashboardNav {...baseProps} accountLabel="ann" />);
    expect(screen.getAllByText("ann").length).toBeGreaterThan(0);
    expect(screen.queryByText("Your booth")).not.toBeInTheDocument();
  });

  it("stamps data-tour=nav-account on the account trigger", () => {
    render(<DashboardNav {...baseProps} />);
    expect(
      screen.getByRole("button", { name: /account menu/i }),
    ).toHaveAttribute("data-tour", "nav-account");
  });

  it("renders the tier badge for the current plan tier", async () => {
    const user = userEvent.setup();
    render(<DashboardNav {...baseProps} tier="qkit" />);
    await user.click(screen.getByRole("button", { name: /account menu/i }));
    expect(screen.getByText("Pro")).toBeInTheDocument();
  });

  it("marks the active nav link via aria-current", () => {
    mocks.state.pathname = "/dashboard/booths";
    render(<DashboardNav {...baseProps} />);
    expect(screen.getByRole("link", { name: "Booths" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Orders" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("opening Feedback from the account menu and submitting calls submitFeedback with vendor source and the picked NPS score", async () => {
    const user = userEvent.setup();
    render(<DashboardNav {...baseProps} />);
    await user.click(screen.getByRole("button", { name: /account menu/i }));
    await user.click(screen.getByRole("menuitem", { name: "Feedback" }));

    await user.click(screen.getByRole("radio", { name: "9" }));
    await user.type(screen.getByLabelText("Message"), "Love the board");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(mocks.submitFeedback).toHaveBeenCalledWith({
      source: "vendor",
      nps: 9,
      message: "Love the board",
    });
  });

  it("a failed feedback submit surfaces an inline error, not a silent failure", async () => {
    mocks.submitFeedback.mockResolvedValue({
      success: false,
      error: "Thanks, you've already sent feedback.",
    });
    const user = userEvent.setup();
    render(<DashboardNav {...baseProps} />);
    await user.click(screen.getByRole("button", { name: /account menu/i }));
    await user.click(screen.getByRole("menuitem", { name: "Feedback" }));

    await user.click(screen.getByRole("radio", { name: "5" }));
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(
      await screen.findByText("Thanks, you've already sent feedback."),
    ).toBeInTheDocument();
  });

  it("passes the three sibling live kits to the account menu's Switch products submenu", async () => {
    const user = userEvent.setup();
    render(<DashboardNav {...baseProps} />);
    await user.click(screen.getByRole("button", { name: /account menu/i }));
    await user.click(await screen.findByText(/switch products/i));

    const loopkit = await screen.findByRole("menuitem", { name: "LoopKit" });
    expect(loopkit).toHaveAttribute("href", "https://loopkit.merqo.io");
    const paykit = await screen.findByRole("menuitem", { name: "PayKit" });
    expect(paykit).toHaveAttribute("href", "https://paykit.merqo.io");
    const stockkit = await screen.findByRole("menuitem", { name: "StockKit" });
    expect(stockkit).toHaveAttribute("href", "https://stockkit.merqo.io");
  });

  it("opening Get help and submitting maps the sheet's message to submitSupportMessage's body field", async () => {
    const user = userEvent.setup();
    render(<DashboardNav {...baseProps} />);
    await user.click(screen.getByRole("button", { name: /account menu/i }));
    await user.click(screen.getByRole("menuitem", { name: "Get help" }));

    await user.click(screen.getByRole("radio", { name: "Payment" }));
    await user.type(
      screen.getByLabelText("Message"),
      "My pass didn't activate",
    );
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(mocks.submitSupportMessage).toHaveBeenCalledWith({
      category: "payment",
      body: "My pass didn't activate",
    });
  });
});

describe("DashboardNav festive switch", () => {
  beforeEach(() => {
    vi.setSystemTime(CHRISTMAS_DAY);
  });

  const openMenu = async () => {
    const user = userEvent.setup();
    render(<DashboardNav {...baseProps} />);
    await user.pointer({
      keys: "[TouchA]",
      target: screen.getByRole("button", { name: /account menu/i }),
    });
  };
  const row = () =>
    screen.queryByRole("menuitem", { name: /Festive decorations/ });

  it("offers the decorations choice in the account menu during a run", async () => {
    await openMenu();
    expect(row()).toHaveTextContent("Subtle");
  });

  it("offers no choice outside a run", async () => {
    vi.setSystemTime(ORDINARY_DAY);
    await openMenu();
    expect(screen.getByRole("menuitem", { name: /Theme/ })).toBeInTheDocument();
    expect(row()).toBeNull();
  });
});
