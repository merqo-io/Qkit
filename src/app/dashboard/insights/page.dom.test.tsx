// @vitest-environment jsdom
import { use } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { overview, history, push } = vi.hoisted(() => ({
  overview: vi.fn(),
  history: vi.fn(),
  push: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("./overview-data", () => ({
  OverviewData: (props: unknown) => {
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
  it("shows the overview by default, passing the day and booth, and loads only that view", async () => {
    render(
      await InsightsPage({
        searchParams: Promise.resolve({ day: "2026-12-12", booth: "b1" }),
      }),
    );
    expect(overview).toHaveBeenCalledWith(
      expect.objectContaining({ day: "2026-12-12", booth: "b1" }),
    );
    expect(history).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "Insights" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Overview" })).toBeChecked();
    expect(
      screen.queryByRole("link", { name: "Orders" }),
    ).not.toBeInTheDocument();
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
    expect(screen.getByRole("radio", { name: "History" })).toBeChecked();
  });

  it("switches between Overview and History, keeping the booth", async () => {
    render(
      await InsightsPage({
        searchParams: Promise.resolve({ booth: "b1" }),
      }),
    );
    await userEvent.click(screen.getByRole("radio", { name: "History" }));
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][0]).toMatch(
      /^\/dashboard\/insights\?view=orders&booth=b1&from=\d{4}-\d{2}-\d{2}&since=[^&]+$/,
    );
  });

  it("shows the new view's skeleton while its data loads, with the header kept", async () => {
    history.mockImplementationOnce(() => {
      use(new Promise(() => undefined));
    });
    render(
      await InsightsPage({
        searchParams: Promise.resolve({ view: "orders" }),
      }),
    );
    expect(
      screen.getByRole("heading", { name: "Insights" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
  });

  it("does nothing when the active view is chosen again", async () => {
    push.mockClear();
    render(await InsightsPage({ searchParams: Promise.resolve({}) }));
    await userEvent.click(screen.getByRole("radio", { name: "Overview" }));
    expect(push).not.toHaveBeenCalled();
  });
});
