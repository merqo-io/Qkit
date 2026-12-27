// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BannerForm } from "./banner-form";

const { setBannerMock } = vi.hoisted(() => ({ setBannerMock: vi.fn() }));
vi.mock("./actions", () => ({ setBanner: setBannerMock }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const off = { banner_enabled: false, banner_message: "" };
const openDialog = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("button", { name: "Save banner" }));
  return screen.findByRole("alertdialog");
};

beforeEach(() => {
  setBannerMock.mockReset().mockResolvedValue({ success: true });
});

describe("BannerForm", () => {
  it("asks for confirmation before saving the toggle and message", async () => {
    const user = userEvent.setup();
    render(<BannerForm initial={off} />);
    await user.click(screen.getByRole("switch"));
    await user.type(screen.getByLabelText(/message/i), "Maintenance tonight");
    const dialog = await openDialog(user);
    expect(setBannerMock).not.toHaveBeenCalled();
    await user.click(
      within(dialog).getByRole("button", { name: "Save banner" }),
    );
    await waitFor(() =>
      expect(setBannerMock).toHaveBeenCalledWith({
        banner_enabled: true,
        banner_message: "Maintenance tonight",
      }),
    );
    expect(setBannerMock).toHaveBeenCalledTimes(1);
  });

  it("saves nothing when the dialog is cancelled", async () => {
    const user = userEvent.setup();
    render(<BannerForm initial={off} />);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(setBannerMock).not.toHaveBeenCalled();
  });

  it("starts reflecting the initial enabled state", () => {
    render(
      <BannerForm
        initial={{ banner_enabled: true, banner_message: "Already live" }}
      />,
    );
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByDisplayValue("Already live")).toBeInTheDocument();
  });
});
