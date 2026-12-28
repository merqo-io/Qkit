// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ShowcaseToggle } from "./showcase-toggle";

const { setShowcase } = vi.hoisted(() => ({ setShowcase: vi.fn() }));
vi.mock("../../actions", () => ({ setVendorShowcase: setShowcase }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
  setShowcase.mockReset().mockResolvedValue({ success: true });
});

describe("ShowcaseToggle", () => {
  it.each([
    [false, "Show on landing page", true],
    [true, "Hide from landing page", false],
  ])("confirms before changing from %s", async (initial, label, show) => {
    const user = userEvent.setup();
    render(<ShowcaseToggle vendorId="vendor-a" initial={initial} />);
    await user.pointer({
      keys: "[TouchA]",
      target: screen.getByRole("button", { name: label }),
    });
    const dialog = await screen.findByRole("alertdialog");
    expect(setShowcase).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: label }));
    await waitFor(() =>
      expect(setShowcase).toHaveBeenCalledWith({ id: "vendor-a", show }),
    );
  });
});
