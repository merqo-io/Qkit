// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
const { refresh, support, error } = vi.hoisted(() => ({
  refresh: vi.fn(),
  support: vi.fn(),
  error: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));
vi.mock("./actions", () => ({
  resolveSupportMessage: support,
}));
vi.mock("sonner", () => ({ toast: { error } }));
import { ResolveMessageButton } from "./resolve-message-button";
beforeEach(() => {
  vi.clearAllMocks();
  support.mockResolvedValue({ success: true });
});
describe.each([
  { label: "support", Button: ResolveMessageButton, action: support },
])("resolve $label", ({ Button, action }) => {
  it("refreshes only after successful resolution", async () => {
    render(<Button id="request-a" />);
    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledWith({ id: "request-a" });
  });
  it("shows failure without hiding the unresolved request", async () => {
    action.mockResolvedValue({ success: false, error: "Try again" });
    render(<Button id="request-a" />);
    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    await waitFor(() => expect(error).toHaveBeenCalledWith("Try again"));
    expect(refresh).not.toHaveBeenCalled();
  });
  it("prevents duplicate clicks while the action is pending", async () => {
    let finish!: (result: { success: boolean }) => void;
    action.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(<Button id="request-a" />);
    const button = screen.getByRole("button", { name: "Resolve" });
    fireEvent.click(button);
    expect(button).toBeDisabled();
    finish({ success: true });
    await waitFor(() => expect(button).toBeEnabled());
    expect(action).toHaveBeenCalledTimes(1);
  });
});
