// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@merqo/ui/primitives";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./booths/actions", () => ({ startNewService: vi.fn() }));

import type { BoothView } from "./board-booths";
import { BoardHeader } from "./board-header";

describe("BoardHeader board settings", () => {
  it("names the settings link in text for a touch user", async () => {
    const user = userEvent.setup();
    render(
      <BoardHeader
        booths={[]}
        selectedBooth={undefined}
        activeBoothCount={0}
        boothIsActive={() => false}
        onToggleBooth={vi.fn()}
        onOpenBoothDialog={vi.fn()}
        onNewOrder={vi.fn()}
        idle={false}
        visibleCount={0}
      />,
      { wrapper: TooltipProvider },
    );
    const link = screen.getByRole("link", { name: "Board settings" });
    await user.pointer({ keys: "[TouchA]", target: link });
    expect(within(link).getByText("Settings")).toBeVisible();
    expect(link).toHaveAttribute("href", "/dashboard/settings");
  });

  it("has no text size group, which lives in the account menu", () => {
    render(
      <BoardHeader
        booths={[]}
        selectedBooth={undefined}
        activeBoothCount={0}
        boothIsActive={() => false}
        onToggleBooth={vi.fn()}
        onOpenBoothDialog={vi.fn()}
        onNewOrder={vi.fn()}
        idle={false}
        visibleCount={0}
      />,
      { wrapper: TooltipProvider },
    );
    expect(screen.queryByRole("group", { name: /text size/i })).toBeNull();
    expect(screen.getByRole("button", { name: "New order" })).toHaveClass(
      "max-sm:h-11",
    );
  });
});

describe("BoardHeader printer chip", () => {
  it("sits right after the customer screen button for a printing booth", () => {
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
    const booth = {
      id: "a",
      name: "Stall",
      is_active: true,
      prints_labels: true,
    } as BoothView;
    render(
      <BoardHeader
        booths={[booth]}
        selectedBooth={undefined}
        activeBoothCount={1}
        boothIsActive={() => true}
        onToggleBooth={vi.fn()}
        onOpenBoothDialog={vi.fn()}
        onNewOrder={vi.fn()}
        idle={false}
        visibleCount={0}
      />,
      { wrapper: TooltipProvider },
    );
    const names = screen
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label") ?? b.textContent);
    expect(names.indexOf("Checking printer")).toBe(1);
    expect(
      screen.getByRole("button", { name: "Checking printer" }),
    ).toHaveClass("max-sm:h-11", "rounded-full");
    vi.unstubAllGlobals();
  });
});
