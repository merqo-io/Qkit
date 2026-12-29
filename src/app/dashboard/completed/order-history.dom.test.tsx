// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { cleanup, render, screen, within } from "@testing-library/react";

type Call = [string, ...unknown[]];

const { gate, ownBooths, calls, result, redirectMock } = vi.hoisted(() => ({
  gate: vi.fn(),
  ownBooths: vi.fn(),
  calls: [] as unknown[][],
  result: {
    booths: [] as unknown[],
    boothErr: null as unknown,
    orders: [] as unknown[],
    count: 0,
    ordersErr: null as unknown,
    older: [] as unknown[],
  },
  redirectMock: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  requireEntitledVendor: gate,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    from: (table: string) => {
      let isOlderProbe = false;
      const chain: Record<string, unknown> = {};
      for (const m of [
        "select",
        "eq",
        "in",
        "is",
        "neq",
        "gte",
        "lt",
        "or",
        "order",
        "range",
        "limit",
      ]) {
        chain[m] = (...args: unknown[]) => {
          calls.push([m, ...args]);
          if (m === "lt" && args[0] === "created_at" && table === "orders") {
            isOlderProbe = true;
          }
          return chain;
        };
      }
      chain.then = (resolve: (v: unknown) => unknown) => {
        let value;
        if (table === "booths") {
          value = { data: result.booths, error: result.boothErr };
        } else if (isOlderProbe && calls.some((c) => c[0] === "limit")) {
          value = { data: result.older, error: null };
        } else {
          value = {
            data: result.orders,
            error: result.ordersErr,
            count: result.count,
          };
        }
        return Promise.resolve(value).then(resolve);
      };
      return chain;
    },
  }),
}));
vi.mock("@/lib/own-booth-numbering", () => ({
  numberingStateForOwnBooths: ownBooths,
}));
import { OrderHistory } from "./order-history";
import { ENTITLEMENTS } from "@/lib/plan.fixtures";

const BOOTH_A = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const BOOTH_B = "9b2e6679-7425-40de-944b-e07fc1f90ae7";

function order(over: Record<string, unknown> = {}) {
  return {
    id: "o1",
    booth_id: BOOTH_A,
    order_number: "0042",
    customer_name: "Ann",
    items: [{ menuItemId: "m", name: "Kopi", price_cents: 150, quantity: 2 }],
    status: "cancelled",
    total_cents: 300,
    discount_cents: 0,
    payment_status: "pending",
    payment_method_kind: null,
    print_status: "not_required",
    source: "qr",
    created_at: "2026-06-12T01:00:00Z",
    completed_at: null,
    ...over,
  };
}

function signIn(tier: "free" | "qkit") {
  gate.mockResolvedValue({
    vendor: {
      id: "vendor-a",
      board_settings: { daily_order_number_reset: false },
    },
    entitlement: ENTITLEMENTS[tier],
  });
}

async function renderPage(params: Record<string, string> = {}) {
  render(await OrderHistory({ searchParams: params }));
}

const callsOf = (name: string) =>
  (calls as Call[]).filter((c) => c[0] === name);

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  result.booths = [{ id: BOOTH_A, name: "Coffee", print_enabled: false }];
  result.boothErr = null;
  result.orders = [order()];
  result.count = 1;
  result.ordersErr = null;
  result.older = [];
  ownBooths.mockResolvedValue({ baselines: {}, starts: {} });
  signIn("qkit");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-12T05:00:00Z"));
});

describe("OrderHistory", () => {
  it("renders the statement controls and a row per order", async () => {
    result.orders = [
      order({
        id: "o2",
        order_number: "0043",
        status: "completed",
        payment_status: "confirmed",
        payment_method_kind: "paynow",
        total_cents: 450,
      }),
      order(),
    ];
    await renderPage();
    expect(screen.getByRole("search")).toBeTruthy();
    expect(
      screen.getByRole("searchbox", { name: "Search orders" }),
    ).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Date range" })).toBeTruthy();
    const chips = within(screen.getByLabelText("Filter orders")).getAllByRole(
      "radio",
    );
    expect(chips.map((c) => c.textContent)).toEqual([
      "All",
      "QR",
      "Not paid online",
      "To check",
      "Cancelled",
    ]);
    expect(
      screen.getByRole("button", { name: /Download statement/ }),
    ).toBeTruthy();

    const paid = screen.getByRole("link", { name: /#0043/ });
    expect(paid.getAttribute("href")).toBe("/dashboard/completed/o2");
    expect(paid.textContent).toContain("S$4.50");
    expect(within(paid).getByText("Paid")).toBeTruthy();
    expect(paid.textContent).toContain("QR");
  });

  it("explains the 4am business day from a single tap hint", async () => {
    result.orders = [order()];
    await renderPage();
    const triggers = screen.getAllByRole("button", {
      name: "About business days",
    });
    expect(triggers).toHaveLength(1);
    await userEvent.click(triggers[0]);
    expect(
      (
        await screen.findAllByText(
          /Each day runs until 4am, so late-night orders count with the evening before\./,
        )
      ).length,
    ).toBeGreaterThan(0);
  });

  it("names the drilled-down day in the range control instead of Custom dates", async () => {
    await renderPage({
      since: "2026-12-16T20:00:00.000Z",
      until: "2026-12-17T20:00:00.000Z",
    });
    const range = screen.getByRole("combobox", { name: "Date range" });
    expect(range.textContent).toContain("Thu 17 Dec");
    expect(range.textContent).not.toContain("Custom dates");
  });

  it("strikes cancelled rows and keeps them visible", async () => {
    await renderPage();
    const row = screen.getByRole("link", { name: /#0042/ });
    expect(within(row).getByText("Cancelled")).toBeTruthy();
    expect(row.textContent).toContain("S$3.00");
    expect(row.querySelector(".line-through")).toBeTruthy();
  });

  it("lists an unpaid cancelled order with no number, unfiltered by the sales rule", async () => {
    result.orders = [order({ order_number: null })];
    await renderPage({ status: "cancelled" });
    expect(callsOf("or")).toEqual([]);
    const row = screen.getByRole("link", { name: /Cancelled/ });
    expect(row.textContent).toMatch(/^Order · 2 x Kopi/);
    expect(row.getAttribute("href")).toBe("/dashboard/completed/o1");
  });

  it("groups by business day with received and pending totals, pending first", async () => {
    result.orders = [
      order({
        id: "o1",
        order_number: "1",
        status: "completed",
        payment_status: "confirmed",
        total_cents: 1000,
        created_at: "2026-06-12T03:00:00Z",
      }),
      order({
        id: "o2",
        order_number: "2",
        status: "pending",
        payment_status: "claimed",
        total_cents: 250,
        created_at: "2026-06-12T02:00:00Z",
      }),
      order({
        id: "o3",
        order_number: "3",
        status: "completed",
        payment_status: "confirmed",
        total_cents: 500,
        created_at: "2026-06-11T10:00:00Z",
      }),
    ];
    await renderPage();
    const sections = screen.getAllByRole("region");
    expect(sections).toHaveLength(2);
    expect(sections[0].textContent).toContain("S$10.00 received");
    expect(sections[0].textContent).toContain("S$2.50 pending");
    const links = within(sections[0]).getAllByRole("link");
    expect(links[0].textContent).toContain("#2");
    expect(links[0].textContent).toContain("To check");
    expect(sections[1].textContent).toContain("S$5.00 received");
  });

  it("shows the Overview back button only for back=overview", async () => {
    await renderPage({ back: "overview", booth: BOOTH_A });
    const back = screen.getByRole("link", { name: /Overview/ });
    expect(back.getAttribute("href")).toBe(
      `/dashboard/insights?view=overview&booth=${BOOTH_A}`,
    );
  });

  it("has no back button by default", async () => {
    await renderPage();
    expect(screen.queryByRole("link", { name: /Overview/ })).toBeNull();
  });

  it("applies kind and until in the query", async () => {
    await renderPage({ kind: "none", until: "2026-06-12T04:00:00Z" });
    expect(callsOf("is")).toContainEqual(["is", "payment_method_kind", null]);
    expect(callsOf("lt")).toContainEqual([
      "lt",
      "created_at",
      "2026-06-12T04:00:00.000Z",
    ]);
  });

  it("searches item names after the read", async () => {
    result.orders = [
      order({
        id: "o1",
        order_number: "1",
        items: [
          { menuItemId: "m", name: "Teh", price_cents: 100, quantity: 1 },
        ],
      }),
      order({ id: "o2", order_number: "2" }),
    ];
    await renderPage({ q: "teh" });
    expect(screen.queryByRole("link", { name: /#2/ })).toBeNull();
    expect(screen.getByRole("link", { name: /#1/ })).toBeTruthy();
  });

  it("shows the booth name on rows for multi-booth vendors", async () => {
    result.booths = [
      { id: BOOTH_A, name: "Coffee" },
      { id: BOOTH_B, name: "Tea" },
    ];
    await renderPage();
    expect(screen.getByRole("link", { name: /#0042/ }).textContent).toContain(
      "Coffee",
    );
  });

  it("explains an empty day and a no-match search", async () => {
    result.orders = [];
    await renderPage();
    expect(screen.getByText("No orders yet today")).toBeTruthy();
    cleanup();
    await renderPage({ q: "zzz" });
    expect(screen.getByText("No matching orders")).toBeTruthy();
  });

  it("shows an error when the read fails", async () => {
    result.ordersErr = { message: "boom" };
    await renderPage();
    expect(screen.getByRole("alert").textContent).toContain("Couldn't load");
  });

  it("applies the plan window and notes hidden older orders on Free", async () => {
    signIn("free");
    result.older = [{ id: "old" }];
    await renderPage({ range: "all" });
    expect(callsOf("gte")).toContainEqual([
      "gte",
      "created_at",
      "2026-06-10T16:00:00.000Z",
    ]);
    expect(
      screen.getByText("Older orders are kept and show on Pro."),
    ).toBeTruthy();
  });

  it("ranks today's orders from the baselines for the vendor's own booth ids", async () => {
    gate.mockResolvedValue({
      vendor: {
        id: "vendor-a",
        board_settings: { daily_order_number_reset: true },
      },
      entitlement: ENTITLEMENTS.qkit,
    });
    ownBooths.mockResolvedValue({
      baselines: { [BOOTH_A]: { day: "0040", services: [] } },
      starts: {},
    });
    await renderPage();
    expect(ownBooths).toHaveBeenCalledWith([BOOTH_A]);
    expect(screen.getByRole("link", { name: /#003/ })).toBeTruthy();
  });

  it("warns when the numbering read was degraded", async () => {
    gate.mockResolvedValue({
      vendor: {
        id: "vendor-a",
        board_settings: { daily_order_number_reset: true },
      },
      entitlement: ENTITLEMENTS.qkit,
    });
    ownBooths.mockResolvedValue({ baselines: {}, starts: {}, degraded: true });
    await renderPage();
    expect(screen.getAllByRole("alert")[0].textContent).toBe(
      "Order numbers may be off. Refresh to retry.",
    );
  });

  it("notes in the empty state that a capped read left older orders unsearched", async () => {
    result.orders = Array.from({ length: 1000 }, (_, i) =>
      order({
        id: `o${i}`,
        order_number: String(i),
        created_at: i < 800 ? "2026-06-12T03:00:00Z" : "2026-06-10T03:00:00Z",
      }),
    );
    await renderPage({ q: "zzz" });
    expect(screen.getByText("No matching orders")).toBeTruthy();
    expect(
      screen.getByText(/older ones are not listed or searched/),
    ).toBeTruthy();
  });
});
