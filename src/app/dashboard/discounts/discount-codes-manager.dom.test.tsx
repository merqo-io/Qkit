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

vi.mock("@merqo/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@merqo/ui")>()),
  EmptyState: ({ title }: { title: string }) => (
    <div data-testid="empty-state">{title}</div>
  ),
}));

import { DiscountCodesManager, type CodeRow } from "./discount-codes-manager";

const BOOTHS = [
  {
    id: "b1",
    name: "Coffee Cart",
    items: [
      { id: "latte", name: "Latte", priced: true },
      { id: "water", name: "Water", priced: false },
    ],
  },
];

const ROW: CodeRow = {
  id: "c1",
  code: "WELCOME10",
  kind: "percent",
  value: 10,
  booth_id: null,
  item_id: null,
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
  it("shows the expiry as a Singapore date", () => {
    const row = { ...ROW, expires_at: "2099-03-04T17:00:00Z" };
    render(<DiscountCodesManager codes={[row]} booths={BOOTHS} canCreate />);
    expect(screen.getByText(/Ends 5 Mar 2099/)).toBeInTheDocument();
  });

  it("keeps the code when delete is cancelled", async () => {
    const user = userEvent.setup();
    render(<DiscountCodesManager codes={[ROW]} booths={BOOTHS} canCreate />);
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
    render(<DiscountCodesManager codes={[ROW]} booths={BOOTHS} canCreate />);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Delete code" }),
    );
    await waitFor(() => expect(deleteDiscountCode).toHaveBeenCalledWith("c1"));
  });

  it("switches between percent and dollar discounts", async () => {
    const user = userEvent.setup();
    render(<DiscountCodesManager codes={[]} booths={BOOTHS} canCreate />);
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

  it("lists a booth-limited free item code with the item name", () => {
    render(
      <DiscountCodesManager
        codes={[
          ROW,
          {
            ...ROW,
            id: "c2",
            code: "FREELATTE",
            kind: "free_item",
            value: null,
            booth_id: "b1",
            item_id: "latte",
          },
        ]}
        booths={BOOTHS}
        canCreate
      />,
    );
    expect(screen.getByText(/Free: Latte/)).toHaveTextContent("Coffee Cart");
    expect(screen.getByText(/10% off/)).toHaveTextContent("All booths");
  });

  it("asks for a booth and a priced item when the code is a free item", async () => {
    const user = userEvent.setup();
    render(<DiscountCodesManager codes={[]} booths={BOOTHS} canCreate />);
    await user.click(screen.getByRole("radio", { name: "Free item" }));
    expect(screen.queryByLabelText("Percent off")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Booth")).toHaveDisplayValue("Choose a booth");
    await user.selectOptions(screen.getByLabelText("Booth"), "b1");
    const item = screen.getByRole("combobox", { name: "Free item" });
    expect(within(item).queryByText("Water")).not.toBeInTheDocument();
    await user.selectOptions(item, "latte");
    expect(item).toHaveValue("latte");
  });
});

describe("DiscountCodesManager empty list", () => {
  it("shows the shared empty state", () => {
    render(<DiscountCodesManager codes={[]} booths={BOOTHS} canCreate />);
    expect(screen.getByTestId("empty-state")).toHaveTextContent(
      "No codes yet.",
    );
  });
});
