// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { overview, history } = vi.hoisted(() => ({
  overview: vi.fn(),
  history: vi.fn(),
}));
vi.mock("../stats/stats-overview", () => ({
  StatsOverview: (props: unknown) => {
    overview(props);
    return <p>Overview body</p>;
  },
}));
vi.mock("../completed/order-history", () => ({
  OrderHistory: (props: unknown) => {
    history(props);
    return <p>History body</p>;
  },
}));
import InsightsPage from "./page";

describe("InsightsPage", () => {
  it("shows the overview by default and loads only that view", async () => {
    render(
      await InsightsPage({
        searchParams: Promise.resolve({ range: "30d", booth: "b1" }),
      }),
    );
    expect(overview).toHaveBeenCalledWith({ range: "30d", booth: "b1" });
    expect(history).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "Insights" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
  it("shows the order history for view=orders and passes its filters through", async () => {
    overview.mockClear();
    render(
      await InsightsPage({
        searchParams: Promise.resolve({ view: "orders", status: "ready" }),
      }),
    );
    expect(history).toHaveBeenCalledWith({
      searchParams: { view: "orders", status: "ready" },
    });
    expect(overview).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Orders" })).toHaveAttribute(
      "href",
      "/dashboard/insights?view=orders",
    );
  });

  it("keeps booth and range when switching tabs", async () => {
    render(
      await InsightsPage({
        searchParams: Promise.resolve({ range: "30d", booth: "b1" }),
      }),
    );
    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "href",
      "/dashboard/insights?view=overview&booth=b1&range=30d",
    );
    const orders = screen.getByRole("link", { name: "Orders" });
    const href = orders.getAttribute("href") ?? "";
    expect(href).toMatch(
      /^\/dashboard\/insights\?view=orders&booth=b1&from=\d{4}-\d{2}-\d{2}&since=[^&]+$/,
    );
  });
});
