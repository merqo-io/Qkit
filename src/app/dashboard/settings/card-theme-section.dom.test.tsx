// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { CardThemeSection } from "./card-theme-section";

const { updateCardTheme } = vi.hoisted(() => ({ updateCardTheme: vi.fn() }));
vi.mock("./actions", () => ({ updateCardTheme }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

beforeEach(() => {
  updateCardTheme.mockReset().mockResolvedValue({ success: true });
  vi.mocked(toast.error).mockReset();
});

describe("CardThemeSection", () => {
  it("shows the three styles with Clean selected", () => {
    render(<CardThemeSection initial="clean" entitled />);
    const options = screen.getAllByRole("radio");
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining("Clean"),
      expect.stringContaining("Ticket"),
      expect.stringContaining("Receipt"),
    ]);
    expect(screen.getByRole("radio", { name: /clean/i })).toBeChecked();
  });

  it("saves a pick for an entitled vendor", async () => {
    const user = userEvent.setup();
    render(<CardThemeSection initial="clean" entitled />);
    await user.click(screen.getByRole("radio", { name: /ticket/i }));
    await waitFor(() => expect(updateCardTheme).toHaveBeenCalledWith("ticket"));
    expect(screen.getByRole("radio", { name: /ticket/i })).toBeChecked();
  });

  it("saves a touch pick and keeps radio semantics, not toggle ones", async () => {
    const user = userEvent.setup();
    render(<CardThemeSection initial="clean" entitled />);
    const ticket = screen.getByRole("radio", { name: /ticket/i });
    await user.pointer({ keys: "[TouchA]", target: ticket });
    await waitFor(() => expect(updateCardTheme).toHaveBeenCalledWith("ticket"));
    expect(ticket).toBeChecked();
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio).not.toHaveAttribute("aria-pressed");
    }
  });

  it("locks Ticket and Receipt for a free vendor and hints at the plan", async () => {
    const user = userEvent.setup();
    render(<CardThemeSection initial="clean" entitled={false} />);
    expect(screen.getByRole("radio", { name: /ticket/i })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByRole("link", { name: /see plans/i })).toHaveAttribute(
      "href",
      "/dashboard/plan",
    );
    await user.click(screen.getByRole("radio", { name: /receipt/i }));
    expect(updateCardTheme).not.toHaveBeenCalled();
    expect(screen.getByRole("radio", { name: /clean/i })).toBeChecked();
  });

  it("puts the choice back and reports a refusal", async () => {
    const user = userEvent.setup();
    updateCardTheme.mockResolvedValue({ success: false, error: "No plan" });
    render(<CardThemeSection initial="clean" entitled />);
    await user.click(screen.getByRole("radio", { name: /receipt/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No plan"));
    expect(screen.getByRole("radio", { name: /clean/i })).toBeChecked();
  });

  it("explains that a saved premium style is paused after a lapse", () => {
    render(<CardThemeSection initial="ticket" entitled={false} />);
    expect(screen.getByText(/Ticket is saved but paused/i)).toBeInTheDocument();
  });

  it("shows no paused hint for Clean", () => {
    render(<CardThemeSection initial="clean" entitled={false} />);
    expect(screen.queryByText(/saved but paused/i)).toBeNull();
  });

  it("shows a mini preview carrying each theme's board hooks, locked or not", () => {
    render(<CardThemeSection initial="clean" entitled={false} />);
    for (const theme of ["clean", "ticket", "receipt"]) {
      const preview = screen.getByTestId(`card-preview-${theme}`);
      expect(preview).toHaveAttribute("data-card-theme", theme);
      expect(preview.querySelector("[data-card-part='top']")).not.toBeNull();
      expect(preview.querySelector("[data-card-part='bottom']")).not.toBeNull();
    }
  });
});
