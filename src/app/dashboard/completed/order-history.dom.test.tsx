// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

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
vi.mock("next/navigation", () => ({ redirect: redirectMock }));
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
  it("renders a row per order with the status and payment badges", async () => {
    await renderPage({ status: "cancelled" });
    expect(
      screen.getByRole("form", { name: "Filter order history" }),
    ).toBeTruthy();
    const row = screen.getByRole("link", { name: /#0042/ }).closest("tr")!;
    expect(row.textContent).toContain("2 x Kopi");
    expect(row.textContent).toContain("$3.00");
    expect(within(row).getByText("Cancelled")).toBeTruthy();
    expect(within(row).getByText("Unpaid")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /#0042/ }).getAttribute("href"),
    ).toBe("/dashboard/completed/o1");
    expect(callsOf("eq")).toContainEqual(["eq", "status", "cancelled"]);
  });

  it("shows every status, not just completed", async () => {
    await renderPage();
    expect(callsOf("eq").some((c) => c[1] === "status")).toBe(false);
    const options = within(
      screen.getByRole("combobox", { name: "Status" }),
    ).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "All statuses",
      "Not cancelled",
      "Waiting",
      "Confirmed",
      "Preparing",
      "Ready",
      "Completed",
      "Cancelled",
    ]);
  });

  it("hides the booth column and filter for a single booth", async () => {
    await renderPage();
    expect(screen.queryByRole("columnheader", { name: "Booth" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Booth" })).toBeNull();
  });

  it("shows booth name and filter for a multi-booth vendor", async () => {
    result.booths = [
      { id: BOOTH_A, name: "Coffee", print_enabled: false },
      { id: BOOTH_B, name: "Tea", print_enabled: false },
    ];
    await renderPage();
    expect(screen.getByRole("columnheader", { name: "Booth" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Booth" })).toBeTruthy();
    expect(callsOf("in")).toContainEqual([
      "in",
      "booth_id",
      [BOOTH_A, BOOTH_B],
    ]);
  });

  it("shows the print badge only for printing booths or printed orders", async () => {
    await renderPage();
    expect(screen.queryByText("Not printed")).toBeNull();
  });

  it("shows the print badge when the booth has printing set up", async () => {
    result.booths = [{ id: BOOTH_A, name: "Coffee", print_enabled: true }];
    result.orders = [order({ print_status: "failed" })];
    await renderPage();
    expect(screen.getByText("Print failed")).toBeTruthy();
  });

  it("shows a range of the total and pagination links", async () => {
    result.orders = [order()];
    result.count = 60;
    await renderPage({ page: "2", status: "ready" });
    expect(screen.getByText("26-50 of 60")).toBeTruthy();
    expect(callsOf("range")).toContainEqual(["range", 25, 49]);
    expect(
      screen.getByRole("link", { name: "Previous" }).getAttribute("href"),
    ).toBe("/dashboard/insights?view=orders&status=ready");
    expect(
      screen.getByRole("link", { name: "Next" }).getAttribute("href"),
    ).toBe("/dashboard/insights?view=orders&status=ready&page=3");
  });

  it("disables Next on the last page", async () => {
    result.count = 1;
    await renderPage();
    expect(screen.getByText("1-1 of 1")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Next" })).toBeNull();
  });

  it("restores filter values from the URL into the form", async () => {
    await renderPage({ q: "ann", status: "ready", payment: "claimed" });
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe(
      "ann",
    );
    expect(
      (screen.getByRole("combobox", { name: "Status" }) as HTMLSelectElement)
        .value,
    ).toBe("ready");
    expect(
      (screen.getByRole("combobox", { name: "Payment" }) as HTMLSelectElement)
        .value,
    ).toBe("claimed");
  });

  it("shows the empty state when there are no orders and no filters", async () => {
    result.orders = [];
    result.count = 0;
    await renderPage();
    expect(screen.getByText("No orders yet today")).toBeTruthy();
  });

  it("explains the plan window when older orders exist and nothing else does", async () => {
    signIn("free");
    result.orders = [];
    result.count = 0;
    result.older = [{ id: "old" }];
    await renderPage();
    expect(screen.getByText("No orders in your history window")).toBeTruthy();
    expect(
      screen.getByText("Older orders are kept and show on Pro."),
    ).toBeTruthy();
  });

  it("asks for a customer name when daily numbers are on", async () => {
    gate.mockResolvedValue({
      vendor: {
        id: "vendor-a",
        board_settings: { daily_order_number_reset: true },
      },
      entitlement: ENTITLEMENTS.qkit,
    });
    await renderPage();
    expect(screen.getByPlaceholderText("Customer name")).toBeTruthy();
  });

  it("shows the no-match state when filters exclude everything", async () => {
    result.orders = [];
    result.count = 0;
    await renderPage({ status: "cancelled" });
    expect(screen.getByText("No matching orders")).toBeTruthy();
  });

  it("shows a retry banner on a load error", async () => {
    result.ordersErr = { message: "boom" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    await renderPage();
    expect(screen.getByRole("alert").textContent).toContain(
      "Couldn't load your orders",
    );
  });

  it("redirects to page one when the page is past the end", async () => {
    result.ordersErr = { code: "PGRST103", message: "range" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    await renderPage({ page: "9", status: "ready" });
    expect(redirectMock).toHaveBeenCalledWith(
      "/dashboard/insights?view=orders&status=ready",
    );
  });
});

describe("OrderHistory history window", () => {
  it("limits Free to 00:00 SGT yesterday in the query", async () => {
    signIn("free");
    await renderPage({ range: "all" });
    expect(callsOf("gte")).toContainEqual([
      "gte",
      "created_at",
      "2026-06-10T16:00:00.000Z",
    ]);
  });

  it("leaves Pro unbounded for All time", async () => {
    await renderPage({ range: "all" });
    expect(callsOf("gte")).toHaveLength(0);
    expect(screen.queryByText(/Older orders are kept/)).toBeNull();
  });

  it("flags hidden older orders for Free", async () => {
    signIn("free");
    result.older = [{ id: "old" }];
    await renderPage();
    expect(callsOf("lt")).toContainEqual([
      "lt",
      "created_at",
      "2026-06-10T16:00:00.000Z",
    ]);
    expect(
      screen.getByText("Older orders are kept and show on Pro."),
    ).toBeTruthy();
  });
});

describe("OrderHistory numbering", () => {
  beforeEach(() => {
    gate.mockResolvedValue({
      vendor: {
        id: "vendor-a",
        board_settings: { daily_order_number_reset: true },
      },
      entitlement: ENTITLEMENTS.qkit,
    });
  });

  it("ranks today's orders from the baselines for the vendor's own booth ids", async () => {
    ownBooths.mockResolvedValue({
      baselines: { [BOOTH_A]: { day: "0040", services: [] } },
      starts: {},
    });
    await renderPage();
    expect(ownBooths).toHaveBeenCalledWith([BOOTH_A]);
    expect(screen.getByRole("link", { name: /#003/ })).toBeTruthy();
    expect(screen.queryByText(/Order numbers may be off/)).toBeNull();
  });

  it("warns when the numbering read was degraded", async () => {
    ownBooths.mockResolvedValue({ baselines: {}, starts: {}, degraded: true });
    await renderPage();
    expect(screen.getAllByRole("alert")[0].textContent).toBe(
      "Order numbers may be off. Refresh to retry.",
    );
  });
});
