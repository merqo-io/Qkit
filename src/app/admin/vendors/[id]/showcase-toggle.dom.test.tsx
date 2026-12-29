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
    [
      false,
      "Show on landing page",
      true,
      "This vendor's profile name and picture become public on the QKit landing page. Get the vendor's permission first.",
    ],
    [
      true,
      "Hide from landing page",
      false,
      "This vendor's profile name and picture are removed from the QKit landing page.",
    ],
  ])("confirms before changing from %s", async (initial, label, show, text) => {
    const user = userEvent.setup();
    render(<ShowcaseToggle vendorId="vendor-a" initial={initial} />);
    await user.pointer({
      keys: "[TouchA]",
      target: screen.getByRole("button", { name: label }),
    });
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveAccessibleDescription(text);
    expect(setShowcase).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: label }));
    await waitFor(() =>
      expect(setShowcase).toHaveBeenCalledWith({ id: "vendor-a", show }),
    );
  });
});
