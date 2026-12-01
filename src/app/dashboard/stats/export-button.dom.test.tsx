// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExportButton } from "./export-button";
import type { StatsSummary } from "@/lib/stats";

const { downloadCsv } = vi.hoisted(() => ({ downloadCsv: vi.fn() }));
vi.mock("@merqo/ui", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  downloadCsv,
}));
vi.mock("@/lib/sales-summary", () => ({
  toSalesSummaryV1: () => ({}),
  salesSummaryToCsv: () => "a,b\n1,2",
}));

describe("ExportButton", () => {
  it("downloads the CSV on touch", async () => {
    const user = userEvent.setup();
    render(
      <ExportButton
        summary={{ topItems: [], itemTotals: {} } as unknown as StatsSummary}
        range="7d"
        boothId="b1"
      />,
    );
    await user.pointer({
      keys: "[TouchA]",
      target: screen.getByRole("button", { name: "Export CSV" }),
    });
    await waitFor(() => expect(downloadCsv).toHaveBeenCalledTimes(1));
    expect(downloadCsv.mock.calls[0]![0]).toBe("qkit-sales-7d.csv");
  });
});
