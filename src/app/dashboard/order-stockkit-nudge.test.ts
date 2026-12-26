import { beforeEach, describe, expect, it, vi } from "vitest";
import { advanceOrder } from "./order-advance-actions";
import { sweepReadyOrders } from "./order-sweep-actions";

const { nudge, orderRow, writeResult, vendorRow } = vi.hoisted(() => ({
  nudge: vi.fn(),
  orderRow: vi.fn(),
  writeResult: vi.fn(),
  vendorRow: vi.fn(),
}));

vi.mock("@/lib/stockkit-nudge", () => ({ nudgeStockkitSales: nudge }));
vi.mock("@/lib/supabase/get-user", () => ({
  getUser: () => Promise.resolve({ id: "v1" }),
}));
vi.mock("@/lib/audit", () => ({
  recordOrderStatusEvent: vi.fn(),
  recordAudit: vi.fn(),
}));
vi.mock("@/app/o/[code]/notify", () => ({ notifyPrintkit: vi.fn() }));
vi.mock("@/lib/supabase/server", () => {
  // One chain for every query: filters return it, and the two ways a query
  // ends here (maybeSingle for a row, awaiting a select) resolve per table.
  const from = (table: string) => {
    let wrote = false;
    const chain = {
      select: () => chain,
      update: () => {
        wrote = true;
        return chain;
      },
      eq: () => chain,
      in: () => chain,
      lt: () => chain,
      maybeSingle: () => (table === "vendors" ? vendorRow() : orderRow()),
      then: (resolve: (value: unknown) => unknown) =>
        resolve(wrote ? writeResult() : { data: [{ id: "b1" }], error: null }),
    };
    return chain;
  };
  return { createServerClient: () => Promise.resolve({ from }) };
});

const ID = "00000000-0000-4000-8000-000000000001";
const order = (status: string, is_test = false) => ({
  data: { id: ID, booth_id: "b1", order_number: null, status, is_test },
  error: null,
});

beforeEach(() => {
  nudge.mockReset();
  orderRow.mockReset().mockReturnValue(order("ready"));
  writeResult.mockReset().mockReturnValue({ data: [{ id: ID }], error: null });
  vendorRow.mockReset().mockReturnValue({
    data: {
      board_settings: {
        aging_min: 5,
        overdue_min: 10,
        sound_id: "chime",
        desktop_notify: false,
        undo_seconds: 4,
        daily_order_number_reset: false,
        show_wait_estimate: true,
        default_prep_minutes: null,
        ready_auto_clear_min: 5,
      },
    },
  });
});

describe("advanceOrder StockKit nudge", () => {
  it("nudges once when the order becomes completed", async () => {
    await expect(advanceOrder(ID)).resolves.toMatchObject({ success: true });
    expect(nudge).toHaveBeenCalledExactlyOnceWith("v1");
  });

  it("does not nudge for a step short of completed", async () => {
    orderRow.mockReturnValue(order("preparing", true));
    await advanceOrder(ID);
    expect(nudge).not.toHaveBeenCalled();
  });

  it("does not nudge for a test order", async () => {
    orderRow.mockReturnValue(order("ready", true));
    await advanceOrder(ID);
    expect(nudge).not.toHaveBeenCalled();
  });

  it.each([
    ["errors", { data: null, error: { message: "boom" } }],
    ["matches no row", { data: [], error: null }],
  ])("does not nudge when the update %s", async (_, result) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    writeResult.mockReturnValue(result);
    await expect(advanceOrder(ID)).resolves.toMatchObject({ success: false });
    expect(nudge).not.toHaveBeenCalled();
  });
});

describe("sweepReadyOrders StockKit nudge", () => {
  it("nudges once however many orders it completes", async () => {
    writeResult.mockReturnValue({
      data: [{ id: "o1" }, { id: "o2" }, { id: "o3" }],
      error: null,
    });
    await sweepReadyOrders();
    expect(nudge).toHaveBeenCalledExactlyOnceWith("v1");
  });

  it.each([
    ["errors", { data: null, error: { message: "boom" } }],
    ["completes nothing", { data: [], error: null }],
  ])("does not nudge when the sweep %s", async (_, result) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    writeResult.mockReturnValue(result);
    await sweepReadyOrders();
    expect(nudge).not.toHaveBeenCalled();
  });
});
