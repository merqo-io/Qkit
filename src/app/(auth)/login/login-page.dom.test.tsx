// @vitest-environment jsdom
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const { authMock, search } = vi.hoisted(() => ({
  search: { value: "" },
  authMock: {
    signInWithOAuth: vi.fn().mockResolvedValue({ error: null }),
    signUp: vi.fn(),
    signInWithPassword: vi.fn(),
    resetPasswordForEmail: vi.fn(),
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search.value),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: authMock }),
}));

import LoginPage from "./page";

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

describe("LoginPage", () => {
  it("shows the expired-link message only for ?error=link", () => {
    search.value = "error=link";
    const { unmount } = render(<LoginPage />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That link is invalid or has expired. Request a new one.",
    );
    unmount();
    search.value = "";
    render(<LoginPage />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders the wordmark, Google button, and email/password form", () => {
    render(<LoginPage />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Welcome back" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "QKit home" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Continue with Google/ }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  it("forces English locale on the Google OAuth consent screen", async () => {
    render(<LoginPage />);
    fireEvent.click(
      screen.getByRole("button", { name: /Continue with Google/ }),
    );
    await waitFor(() =>
      expect(authMock.signInWithOAuth).toHaveBeenCalledWith({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          queryParams: { hl: "en" },
        },
      }),
    );
  });

  it("shows the requirements hint in signup mode only", () => {
    search.value = "";
    const { unmount } = render(<LoginPage />);
    expect(
      screen.queryByRole("button", { name: "Password requirements" }),
    ).toBeNull();
    unmount();
    search.value = "mode=signup";
    render(<LoginPage />);
    expect(
      screen.getByRole("button", { name: "Password requirements" }),
    ).toBeInTheDocument();
  });

  it("shows specific feedback when signup returns a weak_password error", async () => {
    search.value = "mode=signup";
    authMock.signUp.mockResolvedValue({
      data: {},
      error: {
        code: "weak_password",
        reasons: ["pwned"],
        message: "Password is known to be weak.",
      },
    });
    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "a@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "Password1!" },
    });
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);
    expect(
      await screen.findByText(
        "This password has appeared in a data breach. Choose a different one.",
      ),
    ).toBeVisible();
  });

  it("opens in signup mode for ?mode=signup and keeps the URL in sync when toggling", async () => {
    search.value = "mode=signup";
    render(<LoginPage />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Create your account" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Create account" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(window.location.search).not.toContain("mode=signup");
    fireEvent.click(screen.getByRole("button", { name: "Create an account" }));
    expect(window.location.search).toContain("mode=signup");
  });

  it("gives the mode toggle a 44px touch target (focus ring styling is owned by @merqo/ui)", async () => {
    search.value = "";
    render(<LoginPage />);
    const toggle = screen.getByRole("button", { name: "Create an account" });
    expect(toggle).toHaveClass("min-h-11", "inline-flex", "items-center");
    const user = userEvent.setup();
    await user.pointer({ keys: "[TouchA]", target: toggle });
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });
});

describe("LoginPage festive decorations", () => {
  // jsdom has no matchMedia, which the festive strip reads to size itself.
  beforeEach(() => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: false })),
    );
    vi.setSystemTime(CHRISTMAS_DAY);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("decorates the page, the card corner and the wordmark during a run", () => {
    search.value = "";
    const { container } = render(<LoginPage />);

    expect(
      container.querySelector('[data-festive="login"]'),
    ).toBeInTheDocument();
    const motif = container.querySelector(".festive-beside")!;
    expect(motif).not.toBeNull();
    expect(motif.closest("a")).toBeNull();
    expect(
      container
        .querySelector("h1")!
        .previousElementSibling!.querySelector("svg"),
    ).not.toBeNull();
  });

  it("renders nothing festive outside a run", () => {
    vi.setSystemTime(ORDINARY_DAY);
    search.value = "";
    const { container } = render(<LoginPage />);

    expect(
      container.querySelector("[data-festive], .festive-beside"),
    ).toBeNull();
  });
});
