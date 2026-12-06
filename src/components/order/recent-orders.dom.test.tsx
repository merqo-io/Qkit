// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { RecentOrder } from "@/lib/recent-orders";

const { read, goToPay } = vi.hoisted(() => ({
  read: vi.fn(),
  goToPay: vi.fn(),
}));
vi.mock("@/lib/go-to-pay", () => ({ goToPay }));
vi.mock("@/lib/recent-orders", () => ({ getRecentOrdersForBooth: read }));
import { RecentOrders } from "./recent-orders";
const orders: RecentOrder[] = Array.from({ length: 5 }, (_, index) => ({
  boothId: "booth-a",
  orderNumber: String(index + 1).padStart(4, "0"),
  customerName: `Customer ${index}`,
  token: index === 0 ? "access-token" : undefined,
  placedAt: Date.now(),
}));

beforeEach(() => {
  read.mockReset().mockReturnValue(orders);
  goToPay.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("recent customer orders", () => {
  describe("placed date", () => {
    const NOW = new Date("2026-12-07T07:30:00Z");
    const one = (placedAt: unknown) => {
      read.mockReturnValue([{ ...orders[1], placedAt }]);
      render(<RecentOrders boothId="booth-a" />);
    };
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
    });
    it("says Today for an order placed this SGT day", () => {
      one(Date.parse("2026-12-07T06:15:00Z"));
      expect(screen.getByText("Today, 2:15 pm")).toBeInTheDocument();
    });
    it("says Yesterday across the SGT midnight boundary", () => {
      one(Date.parse("2026-12-06T15:30:00Z"));
      expect(screen.getByText("Yesterday, 11:30 pm")).toBeInTheDocument();
    });
    it("shows a short date for older orders", () => {
      one(Date.parse("2026-12-03T06:15:00Z"));
      expect(screen.getByText("3 Dec, 2:15 pm")).toBeInTheDocument();
    });
    it("renders no date when placedAt is missing or invalid", () => {
      one(undefined);
      expect(screen.queryByText(/Today|Yesterday|Dec/)).toBeNull();
      expect(screen.getByRole("link", { name: /#0002/ })).toBeInTheDocument();
    });
  });
  it("renders nothing without locally remembered orders", () => {
    read.mockReturnValue([]);
    const { container } = render(<RecentOrders boothId="unknown" />);
    expect(container).toBeEmptyDOMElement();
    expect(read).toHaveBeenCalledWith("unknown");
  });
  it("collapses long histories while retaining authenticated tracking links", () => {
    render(<RecentOrders boothId="booth-a" />);
    expect(screen.getAllByRole("link")).toHaveLength(3);
    expect(screen.getByRole("link", { name: /#0001/ })).toHaveAttribute(
      "href",
      "/order/booth-a/0001?t=access-token",
    );
    expect(screen.getByRole("link", { name: /#0002/ })).toHaveAttribute(
      "href",
      "/order/booth-a/0002",
    );
    fireEvent.click(screen.getByRole("button", { name: "Show all (5)" }));
    expect(screen.getAllByRole("link")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(screen.getAllByRole("link")).toHaveLength(3);
  });
  it("names an order by the number its status page showed", () => {
    read.mockReturnValue([{ ...orders[0], displayNumber: "3" }]);
    render(<RecentOrders boothId="booth-a" />);
    expect(
      screen.getByRole("link", { name: /#3 for Customer 0/ }),
    ).toHaveAttribute("href", "/order/booth-a/0001?t=access-token");
  });
  it("keeps two orders with the same daily number apart by their permanent link", () => {
    const base = { boothId: "booth-a", customerName: "Ada", token: "t" };
    read.mockReturnValue([
      {
        ...base,
        orderNumber: "0912",
        displayNumber: "001",
        placedAt: Date.parse("2026-10-27T00:05:00+08:00"),
      },
      {
        ...base,
        orderNumber: "0847",
        displayNumber: "001",
        placedAt: Date.parse("2026-10-26T23:55:00+08:00"),
      },
    ]);
    render(<RecentOrders boothId="booth-a" />);
    const links = screen.getAllByRole("link", { name: /#001 for Ada/ });
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/order/booth-a/0912?t=t",
      "/order/booth-a/0847?t=t",
    ]);
  });
  it("links an order still waiting for its number to its pay step", () => {
    read.mockReturnValue([
      {
        boothId: "booth-a",
        customerName: "Ada",
        token: "pay-token",
        placedAt: Date.now(),
      },
    ]);
    render(<RecentOrders boothId="booth-a" />);
    expect(
      screen.getByRole("link", { name: /New order for Ada/ }),
    ).toHaveAttribute("href", "/order/booth-a/pay?t=pay-token");
  });
  it("opens the pay step with one hard navigation", () => {
    read.mockReturnValue([
      {
        boothId: "booth-a",
        customerName: "Ada",
        token: "pay-token",
        placedAt: Date.now(),
      },
    ]);
    render(<RecentOrders boothId="booth-a" />);
    const notPrevented = fireEvent.click(
      screen.getByRole("link", { name: /New order for Ada/ }),
    );
    expect(notPrevented).toBe(false);
    expect(goToPay).toHaveBeenCalledTimes(1);
    expect(goToPay).toHaveBeenCalledWith("booth-a", "pay-token");
  });
  it("leaves a modified click to the browser so a new tab still works", () => {
    read.mockReturnValue([
      {
        boothId: "booth-a",
        customerName: "Ada",
        token: "pay-token",
        placedAt: Date.now(),
      },
    ]);
    render(<RecentOrders boothId="booth-a" />);
    const notPrevented = fireEvent.click(
      screen.getByRole("link", { name: /New order for Ada/ }),
      { ctrlKey: true },
    );
    expect(notPrevented).toBe(true);
    expect(goToPay).not.toHaveBeenCalled();
  });
  it("links a paid order to its status page once it has its number", () => {
    read.mockReturnValue([
      {
        boothId: "booth-a",
        orderNumber: "0024",
        displayNumber: "1",
        customerName: "Ada",
        token: "pay-token",
        placedAt: Date.now(),
      },
    ]);
    render(<RecentOrders boothId="booth-a" />);
    expect(screen.getByRole("link", { name: /#1 for Ada/ })).toHaveAttribute(
      "href",
      "/order/booth-a/0024?t=pay-token",
    );
  });
  it("reloads history for a new booth and omits the toggle for short histories", () => {
    const { rerender } = render(<RecentOrders boothId="booth-a" />);
    read.mockReturnValue([orders[0]]);
    rerender(<RecentOrders boothId="booth-b" />);
    expect(read).toHaveBeenLastCalledWith("booth-b");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
