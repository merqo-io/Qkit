// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
type Fixture = {
  data: unknown;
  error?: { message: string; code?: string };
  failFrom?: number;
};
const { gate, fixtures, from, filters, rpc, board, checklist, serviceClient } =
  vi.hoisted(() => ({
    gate: vi.fn(),
    fixtures: {} as Record<string, Fixture>,
    from: vi.fn(),
    filters: vi.fn(),
    rpc: vi.fn(),
    board: vi.fn(),
    checklist: vi.fn(),
    serviceClient: vi.fn(),
  }));
vi.mock("@/lib/supabase/get-entitlement", () => ({
  requireEntitledVendor: gate,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ from, rpc }),
  createServiceClient: async () => {
    serviceClient();
    return {
      // Numbering reads the rows, as on a database without migration 0156.
      rpc: (name: string, args: unknown) =>
        name === "booth_first_order_numbers"
          ? Promise.resolve({ data: null, error: { code: "PGRST202" } })
          : rpc(name, args),
      from: (table: string) => {
        if (table !== "booth_service_starts") return from(table);
        const log = {
          select: () => log,
          in: () => log,
          gte: () => log,
          then: <T,>(resolve: (value: unknown) => T) =>
            Promise.resolve(
              fixtures.serviceLog ?? { data: [], error: null },
            ).then(resolve),
        };
        return log;
      },
    };
  },
}));
vi.mock("./realtime-order-board", () => ({
  RealtimeOrderBoard: (props: unknown) => {
    board(props);
    return null;
  },
}));
const { arrivalMethods, checkInIds } = vi.hoisted(() => ({
  arrivalMethods: vi.fn(),
  checkInIds: vi.fn(),
}));
vi.mock("@/lib/arrival-method", () => ({
  readArrivalMethods: arrivalMethods,
}));
vi.mock("@/components/board/check-in-booths", () => ({
  CheckInBoothsProvider: ({
    boothIds,
    children,
  }: {
    boothIds: string[];
    children: React.ReactNode;
  }) => {
    checkInIds(boothIds);
    return children;
  },
}));
vi.mock("./setup-checklist", () => ({
  SetupChecklist: (props: unknown) => {
    checklist(props);
    return null;
  },
}));
import DashboardPage from "./page";
beforeEach(() => {
  vi.clearAllMocks();
  arrivalMethods.mockResolvedValue({});
  gate.mockResolvedValue({
    vendor: {
      id: "vendor-a",
      board_settings: { daily_order_number_reset: false },
      tours_seen: {},
    },
    entitlement: { maxBooths: null },
  });
  for (const key of Object.keys(fixtures)) delete fixtures[key];
  rpc.mockResolvedValue({ data: 3, error: null });
  from.mockImplementation((table: string) => {
    let selected = "";
    let afterId: string | null = null;
    const result = () =>
      fixtures[
        selected === "booth_id, order_number, created_at" ? "baselines" : table
      ] ?? {
        data: null,
      };
    const chain = {
      gt: (_column: string, id: string) => {
        afterId = id;
        return chain;
      },
      limit: () => {
        const current = result();
        if (
          afterId !== null &&
          "failFrom" in current &&
          current.failFrom !== undefined
        )
          return Promise.resolve({
            data: null,
            error: { message: "Late page failed" },
          });
        let data = current.data;
        if (Array.isArray(data))
          data = [...data]
            .sort((a, b) => a.id.localeCompare(b.id))
            .filter((row) => afterId === null || row.id > afterId)
            .slice(0, 2);
        else if (data === null && !current.error) data = [];
        return Promise.resolve({
          ...current,
          data,
          error: current.error ?? null,
        });
      },
      range: (from: number, to: number) => {
        const current = result();
        if (
          "failFrom" in current &&
          current.failFrom !== undefined &&
          from >= current.failFrom
        )
          return Promise.resolve({
            data: null,
            error: { message: "Late page failed" },
          });
        let data = current.data;
        if (Array.isArray(data))
          data = data.slice(from, Math.min(to + 1, from + 2));
        else if (data === null && !current.error) data = [];
        return Promise.resolve({
          ...current,
          data,
          error: current.error ?? null,
        });
      },
      select: (value: string) => {
        selected = value;
        return chain;
      },
      eq: (column: string, value: unknown) => {
        filters(table, column, value);
        return chain;
      },
      in: (column: string, value: unknown) => {
        filters(table, column, value);
        return chain;
      },
      gte: (column: string, value: unknown) => {
        filters(table, column, value);
        return chain;
      },
      not: (column: string, op: string, value: string) => {
        filters(table, column, op, value);
        return chain;
      },
      order: () => chain,
      then: <T,>(resolve: (value: ReturnType<typeof result>) => T) =>
        Promise.resolve(result()).then(resolve),
    };
    return chain;
  });
});
const NOW_ISO = new Date().toISOString();
const booths = [
  { id: "a", name: "Coffee", is_active: true, hours: null, daily_cup_cap: 20 },
  { id: "b", name: "Tea", is_active: false, hours: null, daily_cup_cap: null },
];
describe("dashboard initial load", () => {
  it("bounds order filters to one hundred owned booths per request", async () => {
    const manyBooths = Array.from({ length: 101 }, (_, index) => ({
      ...booths[1],
      id: `booth-${index}`,
    }));
    fixtures.booths = { data: manyBooths };
    render(await DashboardPage());
    expect(filters).toHaveBeenCalledWith(
      "orders",
      "booth_id",
      manyBooths.slice(0, 100).map((booth) => booth.id),
    );
    expect(filters).toHaveBeenCalledWith("orders", "booth_id", ["booth-100"]);
    expect(board).toHaveBeenCalledWith(
      expect.objectContaining({ loadError: false }),
    );
  });

  it("keeps the board available when a decorative cup-count request rejects", async () => {
    fixtures.booths = { data: booths };
    rpc.mockRejectedValueOnce(new Error("offline"));
    render(await DashboardPage());
    expect(board).toHaveBeenCalledWith(
      expect.objectContaining({
        loadError: false,
        booths: expect.arrayContaining([
          expect.objectContaining({ id: "a", cups_today: 0 }),
        ]),
      }),
    );
  });
  it("flags an active booth beyond the plan's serve limit", async () => {
    gate.mockResolvedValueOnce({
      vendor: {
        id: "vendor-a",
        board_settings: { daily_order_number_reset: false },
        tours_seen: {},
      },
      entitlement: { maxBooths: 1 },
    });
    fixtures.booths = {
      data: [
        { ...booths[0], created_at: "2026-01-01T00:00:00Z" },
        { ...booths[0], id: "c", created_at: "2026-02-01T00:00:00Z" },
      ],
    };
    render(await DashboardPage());
    expect(board).toHaveBeenCalledWith(
      expect.objectContaining({
        booths: [
          expect.objectContaining({ id: "a", over_limit: false }),
          expect.objectContaining({ id: "c", over_limit: true }),
        ],
      }),
    );
  });
  it("loads booths and active orders beyond a two-row API cap", async () => {
    fixtures.booths = { data: [...booths, { ...booths[1], id: "c" }] };
    const orders = ["first", "second", "third"].map((id) => ({
      id,
      order_number: id,
    }));
    fixtures.orders = { data: orders };
    render(await DashboardPage());
    expect(board).toHaveBeenCalledWith(
      expect.objectContaining({
        initialOrders: orders,
        booths: expect.arrayContaining([expect.objectContaining({ id: "c" })]),
        loadError: false,
      }),
    );
  });

  it("does not expose a partial queue after a late page failure", async () => {
    fixtures.booths = { data: booths };
    fixtures.orders = {
      data: [1, 2, 3].map((id) => ({
        id: String(id),
        order_number: String(id),
      })),
      failFrom: 2,
    };
    render(await DashboardPage());
    expect(board).toHaveBeenCalledWith(
      expect.objectContaining({ initialOrders: [], loadError: true }),
    );
  });
  it("requires vendor authentication before accessing data", async () => {
    gate.mockRejectedValue(new Error("Denied"));
    await expect(DashboardPage()).rejects.toThrow("Denied");
    expect(from).not.toHaveBeenCalled();
  });
  it("avoids order and capacity queries when no booths exist", async () => {
    render(await DashboardPage());
    expect(from).not.toHaveBeenCalledWith("orders");
    expect(rpc).not.toHaveBeenCalled();
    expect(board).toHaveBeenCalledWith(
      expect.objectContaining({
        initialOrders: [],
        booths: [],
        loadError: false,
      }),
    );
    expect(filters).toHaveBeenCalledWith("booths", "vendor_id", "vendor-a");
  });
  it("loads only nonterminal orders for owned booths and omits unnumbered rows", async () => {
    fixtures.booths = { data: booths };
    fixtures.orders = {
      data: [
        { id: "ready", order_number: "A002" },
        { id: "incomplete", order_number: null },
      ],
    };
    render(await DashboardPage());
    expect(filters).toHaveBeenCalledWith("orders", "booth_id", ["a", "b"]);
    expect(filters).toHaveBeenCalledWith(
      "orders",
      "status",
      "in",
      "(completed,cancelled)",
    );
    expect(rpc).toHaveBeenCalledExactlyOnceWith("booth_cups_today", {
      p_booth_id: "a",
    });
    expect(board).toHaveBeenCalledWith(
      expect.objectContaining({
        initialOrders: [{ id: "ready", order_number: "A002" }],
        booths: [
          expect.objectContaining({ id: "a", open: true, cups_today: 3 }),
          expect.objectContaining({ id: "b", open: false, cups_today: 0 }),
        ],
      }),
    );
  });
  it.each(["booths", "orders"])(
    "exposes %s failure instead of presenting an empty successful board",
    async (table) => {
      fixtures.booths = { data: booths };
      fixtures[table] = { data: null, error: { message: "Unavailable" } };
      render(await DashboardPage());
      expect(board).toHaveBeenCalledWith(
        expect.objectContaining({ loadError: true }),
      );
    },
  );
  it.each([
    { data: null, error: { message: "Unavailable" } },
    { data: "invalid", error: null },
  ])(
    "degrades only the decorative capacity count on failure",
    async (result) => {
      fixtures.booths = { data: booths };
      rpc.mockResolvedValue(result);
      render(await DashboardPage());
      expect(board).toHaveBeenCalledWith(
        expect.objectContaining({
          loadError: false,
          booths: expect.arrayContaining([
            expect.objectContaining({ id: "a", cups_today: 0 }),
          ]),
        }),
      );
    },
  );
  it("keeps the first valid daily order number for each booth", async () => {
    gate.mockResolvedValue({
      vendor: {
        id: "vendor-a",
        board_settings: { daily_order_number_reset: true },
        tours_seen: {},
      },
      entitlement: { maxBooths: null },
    });
    fixtures.booths = { data: booths };
    fixtures.baselines = {
      data: [
        { booth_id: "a", order_number: null, created_at: NOW_ISO },
        { booth_id: "a", order_number: "A001", created_at: NOW_ISO },
        { booth_id: "a", order_number: "A002", created_at: NOW_ISO },
        { booth_id: "b", order_number: "B003", created_at: NOW_ISO },
      ],
    };
    render(await DashboardPage());
    expect(board).toHaveBeenCalledWith(
      expect.objectContaining({
        dailyOrderNumberBaselines: {
          a: expect.objectContaining({ day: "A001", services: [] }),
          b: expect.objectContaining({ day: "B003", services: [] }),
        },
      }),
    );
  });
  it.each([false, true])(
    "falls back safely when daily baselines are unavailable: %s",
    async (error) => {
      gate.mockResolvedValue({
        vendor: {
          id: "vendor-a",
          board_settings: { daily_order_number_reset: true },
          tours_seen: {},
        },
        entitlement: { maxBooths: null },
      });
      fixtures.booths = { data: booths };
      fixtures.baselines = error
        ? { data: null, error: { message: "Unavailable" } }
        : { data: null };
      render(await DashboardPage());
      expect(board).toHaveBeenCalledWith(
        expect.objectContaining({
          loadError: false,
          dailyOrderNumberBaselines: {},
        }),
      );
    },
  );
  it("reads numbering through the service client only when daily numbering is on", async () => {
    fixtures.booths = { data: booths };
    render(await DashboardPage());
    expect(serviceClient).not.toHaveBeenCalled();
    gate.mockResolvedValue({
      vendor: {
        id: "vendor-a",
        board_settings: { daily_order_number_reset: true },
        tours_seen: {},
      },
      entitlement: { maxBooths: null },
    });
    render(await DashboardPage());
    expect(serviceClient).toHaveBeenCalledTimes(1);
  });
  it("passes all of today's restarts from the service client's log, which the user client cannot see", async () => {
    gate.mockResolvedValue({
      vendor: {
        id: "vendor-a",
        board_settings: { daily_order_number_reset: true },
        tours_seen: {},
      },
      entitlement: { maxBooths: null },
    });
    fixtures.booths = { data: booths };
    fixtures.booth_service_starts = { data: [] };
    const starts = [0, 1, 2].map((i) =>
      new Date(Date.now() - (3 - i) * 1000).toISOString(),
    );
    fixtures.serviceLog = {
      data: starts.map((started_at) => ({ booth_id: "a", started_at })),
    };
    render(await DashboardPage());
    expect(board).toHaveBeenCalledWith(
      expect.objectContaining({
        serviceStarts: { a: starts },
        numbersDegraded: false,
      }),
    );
  });
  it("flags degraded numbers when the restart log cannot be read", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    gate.mockResolvedValue({
      vendor: {
        id: "vendor-a",
        board_settings: { daily_order_number_reset: true },
        tours_seen: {},
      },
      entitlement: { maxBooths: null },
    });
    fixtures.booths = { data: booths };
    fixtures.serviceLog = {
      data: null,
      error: { code: "42501", message: "permission denied" },
    };
    render(await DashboardPage());
    expect(board).toHaveBeenCalledWith(
      expect.objectContaining({ numbersDegraded: true }),
    );
    spy.mockRestore();
  });
  it("does not query daily baselines without booths", async () => {
    gate.mockResolvedValue({
      vendor: {
        id: "vendor-a",
        board_settings: { daily_order_number_reset: true },
        tours_seen: {},
      },
      entitlement: { maxBooths: null },
    });
    render(await DashboardPage());
    expect(from).not.toHaveBeenCalledWith("orders");
  });

  describe("setup checklist gating on the orders tour", () => {
    const vendorWith = (toursSeen: unknown) => ({
      vendor: {
        id: "vendor-a",
        board_settings: { daily_order_number_reset: false },
        tours_seen: toursSeen,
      },
      entitlement: { maxBooths: null },
    });

    it("passes ordersTourSeen=false until the orders key exists", async () => {
      fixtures.booths = { data: booths };
      gate.mockResolvedValueOnce(vendorWith({ booths: NOW_ISO }));
      render(await DashboardPage());
      expect(checklist).toHaveBeenCalledWith(
        expect.objectContaining({ ordersTourSeen: false }),
      );
    });

    it("passes ordersTourSeen=true once the orders tour is stamped", async () => {
      fixtures.booths = { data: booths };
      gate.mockResolvedValueOnce(vendorWith({ orders: NOW_ISO }));
      render(await DashboardPage());
      expect(checklist).toHaveBeenCalledWith(
        expect.objectContaining({ ordersTourSeen: true }),
      );
    });

    it.each([
      ["a string", "orders"],
      ["a number", 7],
      ["null", null],
    ])(
      "treats tours_seen as %s as not seen instead of throwing",
      async (_label, malformed) => {
        fixtures.booths = { data: booths };
        gate.mockResolvedValueOnce(vendorWith(malformed));
        render(await DashboardPage());
        expect(checklist).toHaveBeenCalledWith(
          expect.objectContaining({ ordersTourSeen: false }),
        );
      },
    );
  });
});

describe("dashboard check-in booths", () => {
  it.each([
    ["a tap booth", { a: "tap" }, []],
    ["a scan booth", { a: "qr_scan" }, ["a"]],
    ["a missing column", {}, []],
    ["a failed read", null, []],
  ])("offers check-in correctly for %s", async (_name, methods, expected) => {
    arrivalMethods.mockResolvedValue(methods);
    fixtures.booths = {
      data: [{ ...booths[0], requires_arrival_confirm: true }],
    };
    render(await DashboardPage());
    expect(checkInIds).toHaveBeenLastCalledWith(expected);
    // The board itself loads whatever the read did.
    expect(board).toHaveBeenCalled();
  });
});
