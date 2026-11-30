// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@merqo/ui/primitives";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./booths/actions", () => ({ startNewService: vi.fn() }));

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
});
