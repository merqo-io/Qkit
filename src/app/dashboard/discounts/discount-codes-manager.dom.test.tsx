// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const deleteDiscountCode = vi.fn();
vi.mock("./actions", () => ({
  createDiscountCode: vi.fn(),
  deleteDiscountCode: (id: string) => deleteDiscountCode(id),
  setDiscountCodeActive: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { DiscountCodesManager, type CodeRow } from "./discount-codes-manager";

const ROW: CodeRow = {
  id: "c1",
  code: "WELCOME10",
  kind: "percent",
  value: 10,
  expires_at: null,
  max_uses: null,
  uses: 0,
  active: true,
};

beforeEach(() => {
  deleteDiscountCode.mockReset();
  deleteDiscountCode.mockResolvedValue({ success: true });
});

describe("DiscountCodesManager", () => {
  it("keeps the code when delete is cancelled", async () => {
    const user = userEvent.setup();
    render(<DiscountCodesManager codes={[ROW]} canCreate />);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(deleteDiscountCode).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("WELCOME10")).toBeInTheDocument();
  });

  it("deletes the code when confirmed", async () => {
    const user = userEvent.setup();
    render(<DiscountCodesManager codes={[ROW]} canCreate />);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Delete code" }),
    );
    await waitFor(() => expect(deleteDiscountCode).toHaveBeenCalledWith("c1"));
  });

  it("switches between percent and dollar discounts", async () => {
    const user = userEvent.setup();
    render(<DiscountCodesManager codes={[]} canCreate />);
    const percent = screen.getByRole("radio", { name: "% off" });
    const fixed = screen.getByRole("radio", { name: "$ off" });
    expect(percent).toBeChecked();
    expect(screen.getByLabelText("Percent off")).toHaveAttribute("max", "100");
    await user.click(fixed);
    expect(fixed).toBeChecked();
    const value = screen.getByLabelText("Dollars off");
    expect(value).toHaveAttribute("step", "0.01");
    expect(value).not.toHaveAttribute("max");
  });
});
