// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

const {
  requireAdmin,
  fixtures,
  from,
  rpc,
  predicates,
  names,
  banner,
  activity,
  ranges,
  since,
  failures,
  errors,
} = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  fixtures: {} as Record<string, unknown>,
  from: vi.fn(),
  rpc: vi.fn(),
  predicates: vi.fn(),
  names: vi.fn(),
  banner: vi.fn(),
  activity: vi.fn(),
  ranges: vi.fn(),
  since: vi.fn(),
  failures: {} as Record<string, number>,
  errors: new Set<string>(),
}));
vi.mock("@/lib/admin/access", () => ({ requireAdmin }));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ from, rpc }),
  createServiceClient: async () => ({ schema: () => ({ from }) }),
}));
vi.mock("@/lib/admin/vendor-names", () => ({ vendorStallNames: names }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../banner-form", () => ({
  BannerForm: (props: unknown) => {
    banner(props);
    return null;
  },
}));
vi.mock("@/lib/admin-activity", () => ({ listActivity: activity }));
import AdminPage from "./page";

beforeEach(() => {
  vi.clearAllMocks();
  requireAdmin.mockResolvedValue({ user: { id: "admin" } });
  names.mockResolvedValue(new Map([["vendor-a", "Coffee stall"]]));
  for (const key of Object.keys(fixtures)) delete fixtures[key];
  for (const key of Object.keys(failures)) delete failures[key];
  errors.clear();
  activity.mockResolvedValue({ rows: [], total: 0 });
  rpc.mockImplementation(async (fn: string) =>
    errors.has(fn)
      ? { data: null, error: { message: "Unavailable" } }
      : { data: fixtures[fn] ?? [], error: null },
  );
  from.mockImplementation((table: string) => {
    const failed = { data: null, count: null, error: { message: "Down" } };
    const result = errors.has(table)
      ? failed
      : { data: fixtures[table] ?? null, error: null };
    let orderIds: string[] | undefined;
    let head = false;
    const eqFilters: [string, unknown][] = [];
    const matching = () =>
      ((fixtures[table] ?? []) as Record<string, unknown>[]).filter((row) =>
        eqFilters.every(([column, value]) => row[column] === value),
      );
    const chain = {
      select: (_columns?: string, options?: { head?: boolean }) => {
        head = options?.head === true;
        return chain;
      },
      order: () => chain,
      gte: (column: string, value: string) => {
        since(table, column, value);
        return chain;
      },
      lt: () => chain,
      or: () => chain,
      not: () => chain,
      range: async (from: number, to: number) => {
        ranges(table, from, to);
        if (failures[table] === from || errors.has(table))
          return { data: null, error: { message: "Unavailable" } };
        const rows = (fixtures[table] ?? []) as Record<string, unknown>[];
        const scoped = orderIds
          ? rows.filter((row) => orderIds?.includes(row.order_id as string))
          : rows;
        return { data: scoped.slice(from, to + 1), error: null };
      },
      limit: () => chain,
      eq: (column: string, value: unknown) => {
        predicates(table, column, value);
        eqFilters.push([column, value]);
        return chain;
      },
      in: (column: string, value: unknown) => {
        predicates(table, column, value);
        if (column === "order_id") orderIds = value as string[];
        return chain;
      },
      maybeSingle: async () => result,
      then: <T,>(resolve: (value: unknown) => T) =>
        Promise.resolve(
          head && !errors.has(table)
            ? { data: null, count: matching().length, error: null }
            : result,
        ).then(resolve),
    };
    return chain;
  });
});

const RECENT = new Date(Date.now() - 2 * 3_600_000).toISOString();

const openOrder = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  booth_id: "booth-a",
  status: "preparing",
  total_cents: 100,
  created_at: RECENT,
  ...extra,
});

const helpRequest = (i: number) => ({
  id: `message-${i}`,
  kit_slug: "qkit",
  status: "open",
  user_id: "vendor-a",
  category: "payment",
  body: `Request ${i}`,
  created_at: RECENT,
});

const section = (name: string) =>
  within(screen.getByRole("heading", { name }).closest("section")!);

/** The text of a key number's cell, found by its label. */
const metric = (label: string) =>
  section("Key numbers").getByText(label).parentElement!.textContent;

const orderLinks = () =>
  screen
    .queryAllByRole("link")
    .filter((a) => a.getAttribute("href")?.startsWith("/admin/orders/"));

describe("admin overview", () => {
  it("does not read privileged data before the admin gate succeeds", async () => {
    requireAdmin.mockRejectedValue(new Error("NOT_FOUND"));
    await expect(AdminPage()).rejects.toThrow("NOT_FOUND");
    expect(from).not.toHaveBeenCalled();
  });
  it("renders a safe empty overview with default settings", async () => {
    render(await AdminPage());
    expect(
      screen.getByRole("heading", { name: "Overview" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resolve" })).toBeNull();
    expect(screen.queryByText(/more help requests/i)).toBeNull();
    expect(screen.getByText("Nothing needs attention.")).toBeInTheDocument();
    expect(screen.getByText("No activity recorded yet.")).toBeInTheDocument();
    expect(screen.queryByText("Open work")).toBeNull();
    expect(screen.queryByText("Staff tools")).toBeNull();
    expect(from).not.toHaveBeenCalledWith("admin_audit");
    expect(from).not.toHaveBeenCalledWith("order_status_events");
  });
  it("shows help feedback from the counts function and a bounded comment query", async () => {
    fixtures.help_feedback_counts = [
      { article_slug: "getting-started", helpful: 2, not_helpful: 3 },
    ];
    fixtures.help_feedback = [];
    render(await AdminPage());
    expect(rpc).toHaveBeenCalledWith("help_feedback_counts");
    expect(predicates).toHaveBeenCalledWith("help_feedback", "helpful", false);
    expect(screen.getByText(/2 helpful, 3 not helpful/)).toBeInTheDocument();
  });
  it("reports vendor GMV without cancelled orders", async () => {
    const current = new Date().toISOString();
    fixtures.vendors = [
      { id: "vendor-a", created_at: current },
      { id: "vendor-b", created_at: "2000-01-01T00:00:00Z" },
    ];
    fixtures.vendor_entitlements = [
      {
        vendor_id: "vendor-a",
        tier: "qkit",
        founder: false,
        stats_window: "90d",
        event_pass_starts_at: null,
        event_pass_ends_at: null,
        valid_until: null,
      },
    ];
    fixtures.booths = [
      {
        id: "booth-a",
        name: "Coffee stall",
        vendor_id: "vendor-a",
        is_active: true,
      },
    ];
    fixtures.orders = [
      {
        id: "order-a",
        booth_id: "booth-a",
        status: "completed",
        total_cents: 600,
        created_at: current,
      },
      {
        id: "order-b",
        booth_id: "booth-a",
        status: "cancelled",
        total_cents: 2000,
        created_at: current,
      },
    ];
    fixtures.events = [
      { type: "landing_cta", created_at: current },
      { type: "upgrade_cta", created_at: current },
    ];
    render(await AdminPage());
    expect(metric("GMV, 30 days")).toContain("S$6.00");
    expect(metric("Active vendors, 30 days")).toContain("1");
    expect(metric("Vendors")).toContain("All time. 1 paid.");
    expect(metric("Active booths")).toContain("1");
    expect(from).not.toHaveBeenCalledWith("order_status_events");
  });
  it("scopes the shared support inbox to QKit and lists open help requests", async () => {
    const created_at = "2026-01-01T12:55:00Z";
    fixtures.support_messages = [
      {
        id: "message-a",
        user_id: "vendor-a",
        category: "payment",
        body: "Please help with checkout",
        created_at,
      },
      {
        id: "message-b",
        user_id: "missing-vendor",
        category: "unlisted-category",
        body: "Another request",
        created_at,
      },
    ];
    render(await AdminPage());
    expect(predicates).toHaveBeenCalledWith(
      "support_messages",
      "kit_slug",
      "qkit",
    );
    expect(predicates).toHaveBeenCalledWith(
      "support_messages",
      "status",
      "open",
    );
    expect(screen.getByText("Please help with checkout")).toBeInTheDocument();
    expect(screen.getByText("unlisted-category")).toBeInTheDocument();
    expect(screen.getAllByText(/01 Jan, 20:55:00 SGT/).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByRole("link", { name: "Coffee stall" })).toHaveAttribute(
      "href",
      "/admin/vendors/vendor-a",
    );
  });
  it("loads history only for nonterminal orders and uses configured settings", async () => {
    fixtures.orders = [
      {
        id: "active-order",
        booth_id: "booth-a",
        status: "pending",
        total_cents: 100,
        created_at: RECENT,
      },
    ];
    fixtures.order_status_events = [
      {
        order_id: "active-order",
        to_status: "pending",
        created_at: RECENT,
      },
    ];
    fixtures.platform_settings = {
      banner_enabled: true,
      banner_message: "Maintenance tonight",
    };
    render(await AdminPage());
    expect(predicates).toHaveBeenCalledWith("order_status_events", "order_id", [
      "active-order",
    ]);
    expect(banner).toHaveBeenCalledWith({
      initial: fixtures.platform_settings,
    });
    expect(orderLinks().map((a) => a.getAttribute("href"))).toEqual([
      "/admin/orders/active-order",
    ]);
    expect(screen.getByText(/^Order stuck for 2 hr$/)).toBeInTheDocument();
  });
});
it("reads the signup cohort beyond the first API page and counts the fleet by head query", async () => {
  fixtures.vendors = Array.from({ length: 1001 }, (_, index) => ({
    id: `vendor-${index}`,
    created_at: new Date().toISOString(),
  }));
  fixtures.orders = [];
  fixtures.booths = [];
  render(await AdminPage());
  expect(ranges).toHaveBeenCalledWith("vendors", 1000, 1999);
  expect(screen.getAllByText("1001").length).toBeGreaterThan(0);
});

it("shows orders and GMV as unavailable, not partial, after a later page fails", async () => {
  fixtures.orders = Array.from({ length: 1000 }, (_, index) =>
    openOrder(`order-${index}`, { status: "completed" }),
  );
  failures.orders = 1000;
  fixtures.support_messages = [helpRequest(1)];
  render(await AdminPage());
  expect(metric("GMV, 30 days")).toContain("Unavailable");
  expect(metric("Active vendors, 30 days")).toContain("Unavailable");
  expect(metric("Orders, 7 days")).toContain("Unavailable");
  expect(screen.queryByText("S$1,000.00")).not.toBeInTheDocument();
  expect(
    screen.getByText("Stuck orders could not be checked"),
  ).toBeInTheDocument();
  expect(screen.getByText("Request 1")).toBeInTheDocument();
});

it("uses recent status history beyond the first page instead of falsely flagging a stuck order", async () => {
  fixtures.orders = [openOrder("active-order")];
  fixtures.order_status_events = [
    ...Array.from({ length: 1000 }, () => ({
      order_id: "active-order",
      to_status: "confirmed",
      created_at: RECENT,
    })),
    {
      order_id: "active-order",
      to_status: "preparing",
      created_at: new Date().toISOString(),
    },
  ];
  render(await AdminPage());
  expect(ranges).toHaveBeenCalledWith("order_status_events", 1000, 1999);
  expect(orderLinks()).toEqual([]);
});

it("bounds history query IDs and includes orders from subsequent batches", async () => {
  fixtures.orders = Array.from({ length: 101 }, (_, index) =>
    openOrder(`order-${index}`),
  );
  fixtures.order_status_events = Array.from({ length: 101 }, (_, index) => ({
    order_id: `order-${index}`,
    to_status: "preparing",
    created_at: new Date().toISOString(),
  }));
  render(await AdminPage());
  const batches = predicates.mock.calls.filter(
    ([table, column]) =>
      table === "order_status_events" && column === "order_id",
  );
  expect(batches.every(([, , ids]) => ids.length <= 100)).toBe(true);
  expect(batches.some(([, , ids]) => ids.includes("order-100"))).toBe(true);
  expect(orderLinks()).toEqual([]);
});

it("says stuck orders are unchecked instead of raising false alarms", async () => {
  fixtures.orders = [openOrder("active-order")];
  failures.order_status_events = 0;
  render(await AdminPage());
  expect(
    screen.getByText("Stuck orders could not be checked"),
  ).toBeInTheDocument();
  expect(orderLinks()).toEqual([]);
  expect(screen.queryByText("Nothing needs attention.")).toBeNull();
});

it("never reads an order older than two weeks as stuck, but counts it in GMV", async () => {
  fixtures.orders = [
    openOrder("old-order", {
      created_at: new Date(Date.now() - 20 * 86_400_000).toISOString(),
    }),
  ];
  render(await AdminPage());
  expect(orderLinks()).toEqual([]);
  expect(metric("GMV, 30 days")).toContain("S$1.00");
});

it("reads orders from 30 days back and their history from 14", async () => {
  fixtures.orders = [openOrder("active-order")];
  render(await AdminPage());
  // Paged reads repeat their filter, so only the distinct windows matter.
  const daysBack = (table: string) => [
    ...new Set(
      since.mock.calls
        .filter(([name, column]) => name === table && column === "created_at")
        .map(([, , from]) =>
          Math.round((Date.now() - Date.parse(from)) / 86_400_000),
        ),
    ),
  ];
  expect(daysBack("orders")).toEqual([30]);
  expect(daysBack("order_status_events")).toEqual([14]);
});

it("previews three rows of each sort and keeps the rest in full lists", async () => {
  fixtures.support_messages = Array.from({ length: 7 }, (_, i) =>
    helpRequest(i),
  );
  fixtures.orders = Array.from({ length: 6 }, (_, i) =>
    openOrder(`order-${i}`),
  );
  render(await AdminPage());
  expect(
    screen.getByRole("link", { name: "4 more help requests, 7 open" }),
  ).toHaveAttribute("href", "#help-requests");
  expect(
    screen.getByRole("link", { name: "3 more stuck orders, 6 stuck" }),
  ).toHaveAttribute("href", "#stuck-orders");
  expect(
    section("More help requests · 4").getByText("Request 6"),
  ).toBeVisible();
  expect(
    section("More stuck orders · 3")
      .getAllByRole("link")
      .map((a) => a.getAttribute("href")),
  ).toEqual([3, 4, 5].map((i) => `/admin/orders/order-${i}`));
  expect(screen.getAllByRole("button", { name: "Resolve" })).toHaveLength(7);
});

it("uses the singular for one more row of a sort", async () => {
  fixtures.support_messages = Array.from({ length: 4 }, (_, i) =>
    helpRequest(i),
  );
  fixtures.orders = Array.from({ length: 4 }, (_, i) =>
    openOrder(`order-${i}`),
  );
  render(await AdminPage());
  expect(
    screen.getByRole("link", { name: "1 more help request, 4 open" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "1 more stuck order, 4 stuck" }),
  ).toBeInTheDocument();
});

it("does not present a capped read as the full total", async () => {
  fixtures.support_messages = Array.from({ length: 200 }, (_, i) =>
    helpRequest(i),
  );
  fixtures.vendor_entitlements = Array.from({ length: 1000 }, (_, i) => ({
    vendor_id: `vendor-${i}`,
    tier: "qkit",
    founder: false,
    stats_window: "90d",
    event_pass_starts_at: null,
    event_pass_ends_at: null,
    valid_until: null,
  }));
  render(await AdminPage());
  expect(
    screen.getByRole("link", { name: "197+ more help requests, 200+ open" }),
  ).toBeInTheDocument();
  // No share of the stage before: the paid count may be short.
  expect(screen.getByText("Subscribed").parentElement?.textContent).toMatch(
    /^Subscribed\s*\d+\+$/,
  );
  expect(metric("Vendors")).toContain("1000+ paid");
});

it("names the change against the previous week", async () => {
  const daysAgo = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString();
  fixtures.orders = [1, 2, 3, 9, 10].map((days) =>
    openOrder(`order-${days}`, {
      status: "completed",
      created_at: daysAgo(days),
    }),
  );
  render(await AdminPage());
  expect(metric("Orders, 7 days")).toContain("3Up 50% on the 7 days before");
});

it("shows each failed count as unavailable, never as zero", async () => {
  for (const table of ["vendors", "booths", "events", "vendor_entitlements"]) {
    errors.add(table);
  }
  render(await AdminPage());
  expect(metric("Vendors")).toContain("Unavailable");
  expect(metric("Vendors")).toContain("Paid count unavailable");
  expect(metric("Vendors")).toContain("7 day signups unavailable");
  expect(metric("Active booths")).toContain("Unavailable");
  for (const label of [
    "Signed up",
    "Created a booth",
    "Took an order",
    "Subscribed",
    "Landing CTA clicks, all time",
  ]) {
    expect(screen.getByText(label).parentElement).toHaveTextContent(
      "Unavailable",
    );
  }
});

it("shows an error, not an all clear, when neither attention source loads", async () => {
  errors.add("support_messages");
  failures.orders = 0;
  render(await AdminPage());
  expect(screen.queryByText("Nothing needs attention.")).toBeNull();
  expect(screen.getByText(/what needs attention/i)).toBeInTheDocument();
});

it("says which source failed when the other still loads", async () => {
  errors.add("support_messages");
  render(await AdminPage());
  expect(
    screen.getByText("Help requests could not be loaded"),
  ).toBeInTheDocument();
});

it("keeps help requests listed when vendor names cannot be read", async () => {
  fixtures.support_messages = [helpRequest(1)];
  names.mockRejectedValue(new Error("rpc down"));
  render(await AdminPage());
  expect(
    screen.getByRole("link", { name: "Name unavailable" }),
  ).toHaveAttribute("href", "/admin/vendors/vendor-a");
});

it("does not call a booth unknown when the booth read failed", async () => {
  fixtures.orders = [openOrder("active-order")];
  errors.add("booths");
  render(await AdminPage());
  expect(
    screen.getByRole("link", { name: "Booth name unavailable" }),
  ).toBeInTheDocument();
  expect(metric("Active vendors, 30 days")).toContain("Unavailable");
});

it("hides the banner form, help votes and activity behind their own errors", async () => {
  errors.add("platform_settings");
  errors.add("help_feedback_counts");
  activity.mockResolvedValue(null);
  render(await AdminPage());
  expect(banner).not.toHaveBeenCalled();
  expect(
    screen.getByText("Banner settings could not be loaded."),
  ).toBeInTheDocument();
  expect(
    screen.getByText("Help article votes are unavailable."),
  ).toBeInTheDocument();
  expect(
    screen.getByText("Recent activity could not be loaded."),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Platform banner" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Help articles to re-check" }),
  ).toBeInTheDocument();
});

it("lists the newest staff actions with their manifest labels", async () => {
  activity.mockResolvedValue({
    rows: Array.from({ length: 9 }, (_, i) => ({
      id: `entry-${i}`,
      action: "qkit.banner.set",
      actor: `staff-${i}@example.com`,
      target: "Coffee stall",
      targetHref: "/admin/vendors/vendor-a",
      createdAt: RECENT,
    })),
    total: 9,
  });
  render(await AdminPage());
  expect(screen.getByText("staff-7@example.com")).toBeInTheDocument();
  expect(screen.queryByText("staff-8@example.com")).toBeNull();
  expect(
    screen.getAllByRole("link", { name: "Coffee stall" })[0],
  ).toHaveAttribute("href", "/admin/vendors/vendor-a");
});
