// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Overview } from "./overview";
import type { OverviewModel } from "./overview-model";

const MODEL: OverviewModel = {
  day: "2026-12-12",
  dayLabel: "Sat 12 Dec",
  months: [
    {
      month: "2026-12",
      label: "December",
      madeCents: 124_000,
      daysOut: 2,
      days: [
        {
          day: "2026-12-12",
          label: "Sat 12 Dec",
          orderCount: 84,
          madeCents: 124_000,
          href: "/dashboard/insights?view=overview&day=2026-12-12",
        },
        {
          day: "2026-12-06",
          label: "Sun 6 Dec",
          orderCount: 81,
          madeCents: 118_000,
          href: "/dashboard/insights?view=overview&day=2026-12-06",
        },
      ],
    },
  ],
  hero: { madeCents: 124_000, orderCount: 84 },
  comparisons: {
    "last-day-out": {
      deltaCents: 6000,
      otherDay: "2026-12-06",
      otherLabel: "Sun 6 Dec",
    },
    "same-weekday": {
      deltaCents: -2500,
      otherDay: "2026-12-05",
      otherLabel: "Sat 5 Dec",
    },
  },
  claimed: {
    count: 2,
    href: "/dashboard/insights?view=orders&payment=claimed&back=overview",
  },
  money: [
    {
      key: "paynow",
      label: "Paid by QR",
      note: "71 orders",
      count: 71,
      cents: 111_800,
      tone: "success",
      href: "/dashboard/insights?view=orders&payment=confirmed&kind=paynow&back=overview",
    },
    {
      key: "cancelled",
      label: "Cancelled",
      note: "3 orders, no money taken",
      count: 3,
      cents: 0,
      tone: "muted",
      href: "/dashboard/insights?view=orders&status=cancelled&back=overview",
    },
  ],
  sold: {
    items: [
      {
        name: "Kopi O",
        qty: 42,
        cents: 21_000,
        options: "iced 12 · less sugar 9",
        usualQty: 36,
        marker: { direction: "up", amount: 6 },
      },
      {
        name: "Teh peng",
        qty: 9,
        cents: 2700,
        options: "",
        usualQty: 8,
        marker: null,
      },
    ],
    noSales: ["Ice kachang"],
  },
  rush: {
    sentence: "Busiest 11am to 12pm. Customers waited up to 14 min.",
    hours: [
      {
        hour: 10,
        label: "10am",
        orders: 18,
        waitMin: 6,
        slow: false,
        href: "/dashboard/insights?view=orders&since=a&until=b&back=overview",
      },
      {
        hour: 11,
        label: "11am",
        orders: 31,
        waitMin: 14,
        slow: true,
        href: "/dashboard/insights?view=orders&since=c&until=d&back=overview",
      },
    ],
  },
};

beforeEach(() => window.localStorage.clear());

describe("Overview", () => {
  it("shows the big figure, order count and the last-day-out comparison", () => {
    render(<Overview model={MODEL} />);
    expect(screen.getByText("S$1,240")).toBeInTheDocument();
    expect(screen.getByText("84 orders")).toBeInTheDocument();
    expect(screen.getByText("+S$60")).toBeInTheDocument();
    expect(
      screen.getByText("vs your last day out, Sun 6 Dec"),
    ).toBeInTheDocument();
  });

  it("hides the comparison when there is no earlier day", () => {
    render(
      <Overview
        model={{
          ...MODEL,
          comparisons: { "last-day-out": null, "same-weekday": null },
        }}
      />,
    );
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
    expect(screen.queryByText(/vs your last day out/)).toBeNull();
  });

  it("switches the comparison basis and remembers it", async () => {
    const { unmount } = render(<Overview model={MODEL} />);
    await userEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.getByText("-S$25")).toBeInTheDocument();
    expect(screen.getByText("vs last week, Sat 5 Dec")).toBeInTheDocument();
    expect(window.localStorage.getItem("qkit.insights.basis")).toBe(
      "same-weekday",
    );
    unmount();
    render(<Overview model={MODEL} />);
    expect(screen.getByText("vs last week, Sat 5 Dec")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.getByText("vs your last day out, Sun 6 Dec")).toBeVisible();
  });

  it("explains the 4am business day from a tap hint", async () => {
    render(<Overview model={MODEL} />);
    await userEvent.click(
      screen.getByRole("button", { name: "About business days" }),
    );
    expect(
      (
        await screen.findAllByText(
          /Each day runs until 4am, so late-night orders count with the evening before\./,
        )
      ).length,
    ).toBeGreaterThan(0);
  });

  it("opens a day list grouped by month with totals and day links", async () => {
    render(<Overview model={MODEL} />);
    await userEvent.click(screen.getByRole("button", { name: /Sat 12 Dec/ }));
    const december = await screen.findByRole("region", { name: "December" });
    expect(within(december).getByText("2 days out")).toBeInTheDocument();
    expect(
      within(december).getByRole("link", { name: /Sun 6 Dec/ }),
    ).toHaveAttribute(
      "href",
      "/dashboard/insights?view=overview&day=2026-12-06",
    );
  });

  it("starts on Money with the to-check callout and linked rows", () => {
    render(<Overview model={MODEL} />);
    expect(screen.getByText("2 customers say they paid")).toBeInTheDocument();
    expect(screen.getByText(/tap Check payment on the board/)).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Check these orders" }),
    ).toHaveAttribute("href", MODEL.claimed?.href);
    const row = screen.getByRole("link", { name: /Paid by QR/ });
    expect(row).toHaveAttribute("href", MODEL.money[0].href);
    expect(row).toHaveTextContent("S$1,118");
  });

  it("omits the callout when nothing is claimed", () => {
    render(<Overview model={{ ...MODEL, claimed: null }} />);
    expect(screen.queryByText(/say they paid/)).toBeNull();
  });

  it("shows what sold against the usual, with a marker only for big gaps", async () => {
    render(<Overview model={MODEL} />);
    await userEvent.click(screen.getByRole("tab", { name: "What sold" }));
    expect(screen.getByText("Kopi O")).toBeInTheDocument();
    expect(screen.getByText("iced 12 · less sugar 9")).toBeInTheDocument();
    expect(screen.getByText(/↑\s*6/)).toBeInTheDocument();
    expect(screen.queryByText(/↓/)).toBeNull();
    expect(screen.getByText(/No sales: Ice kachang/)).toBeInTheDocument();
  });

  it("shows the rush hours and links each to its orders", async () => {
    render(<Overview model={MODEL} />);
    await userEvent.click(screen.getByRole("tab", { name: "Rush" }));
    expect(
      screen.getByText("Busiest 11am to 12pm. Customers waited up to 14 min."),
    ).toBeInTheDocument();
    const hour = screen.getByRole("link", { name: "11am, 31 orders" });
    expect(hour).toHaveAttribute("href", MODEL.rush.hours[1].href);
    expect(hour).toHaveTextContent("waited up to 14 min");
  });
});
