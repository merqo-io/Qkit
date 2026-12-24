// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const { auth, push, refresh, params, toast } = vi.hoisted(() => ({
  auth: {
    signInWithOAuth: vi.fn(),
    signUp: vi.fn(),
    signInWithPassword: vi.fn(),
    resetPasswordForEmail: vi.fn(),
  },
  push: vi.fn(),
  refresh: vi.fn(),
  params: { mode: "" },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh }),
  useSearchParams: () => new URLSearchParams(params.mode ? "mode=signup" : ""),
}));
vi.mock("sonner", () => ({ toast }));
import LoginPage from "./page";

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  // An ordinary date, so no festive decoration depends on when this runs.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-04-15T04:00:00Z"));
  vi.clearAllMocks();
  params.mode = "";
  auth.signInWithPassword.mockResolvedValue({ error: null });
  auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
  auth.resetPasswordForEmail.mockResolvedValue({ error: null });
  auth.signInWithOAuth.mockResolvedValue({ error: null });
});

function fill(email = "vendor@example.com", password = "valid-password") {
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: email },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: password },
  });
}

describe("vendor authentication flows", () => {
  it("signs in with validated credentials and refreshes the session-dependent dashboard", async () => {
    render(<LoginPage />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: "vendor@example.com",
      password: "valid-password",
    });
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("maps a raw Supabase sign-in error to safe copy and releases submission for retry", async () => {
    auth.signInWithPassword.mockResolvedValue({
      error: {
        code: "invalid_credentials",
        message: "Invalid login credentials for vendor@example.com",
      },
    });
    render(<LoginPage />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Wrong email or password.")).toBeVisible();
    expect(screen.queryByText(/vendor@example.com for/)).toBeNull();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    expect(push).not.toHaveBeenCalled();
  });
  it("hides an unknown Supabase message behind generic copy", async () => {
    auth.signInWithPassword.mockResolvedValue({
      error: { message: "database exploded: pg_hba.conf" },
    });
    render(<LoginPage />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByText("Could not sign in. Try again."),
    ).toBeVisible();
    expect(screen.queryByText(/pg_hba/)).toBeNull();
  });
  it("rejects a short password before making a sign-in request", async () => {
    render(<LoginPage />);
    fill("vendor@example.com", "short");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Password")).toHaveAttribute(
        "aria-invalid",
        "true",
      ),
    );
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });
  it("waits for signup email confirmation instead of entering an unauthenticated dashboard", async () => {
    params.mode = "signup";
    render(<LoginPage />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByRole("heading", { name: "Check your email" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/We sent a confirmation link/)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(
      screen.getByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument();
  });
  it("enters the dashboard when signup already establishes a session", async () => {
    auth.signUp.mockResolvedValue({
      data: { session: { user: { id: "vendor" } } },
      error: null,
    });
    render(<LoginPage />);
    fireEvent.click(screen.getByRole("button", { name: "Create an account" }));
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("keeps signup errors in the signup form without leaking the message", async () => {
    auth.signUp.mockResolvedValue({
      data: { session: null },
      error: { message: "Signup unavailable" },
    });
    params.mode = "signup";
    render(<LoginPage />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByText("Could not create your account. Try again."),
    ).toBeVisible();
    expect(screen.queryByText(/Signup unavailable/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Create account" }),
    ).toBeEnabled();
    expect(push).not.toHaveBeenCalled();
  });
  it("requires an email before requesting a password reset", () => {
    render(<LoginPage />);
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(screen.getByText("Enter your email first.")).toBeVisible();
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });
  it("requests recovery through the local callback and shows its destination", async () => {
    render(<LoginPage />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(
      await screen.findByText(/We sent a password reset link to/),
    ).toBeVisible();
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith(
      "vendor@example.com",
      {
        redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
      },
    );
  });
  it("reports reset delivery errors with generic copy and without claiming email was sent", async () => {
    auth.resetPasswordForEmail.mockResolvedValue({
      error: { message: "Delivery failed" },
    });
    render(<LoginPage />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(
      await screen.findByText("Could not send the reset link. Try again."),
    ).toBeVisible();
    expect(screen.queryByText(/Delivery failed/)).toBeNull();
    expect(screen.queryByText(/We sent a password reset link/)).toBeNull();
  });
  it("reports OAuth errors with generic copy and keeps the login options usable", async () => {
    auth.signInWithOAuth.mockResolvedValue({
      error: { message: "Provider unavailable" },
    });
    render(<LoginPage />);
    fireEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    expect(
      await screen.findByText("Could not sign in with Google. Try again."),
    ).toBeVisible();
    expect(screen.queryByText(/Provider unavailable/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Continue with Google" }),
    ).toBeEnabled();
  });
});
