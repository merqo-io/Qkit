const { notifyPrintkitMock, upsertMock } = vi.hoisted(() => ({
  notifyPrintkitMock: vi.fn(),
  upsertMock: vi.fn(),
}));
vi.mock("@/app/o/[code]/notify", () => ({
  notifyPrintkit: notifyPrintkitMock,
}));
import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  advanceOrder,
  revertOrderAdvance,
  restoreAutoCompleted,
  reprintLabel,
} from "./order-advance-actions";
import {
  cancelOrder,
  bumpOrder,
  markOrderNoShow,
} from "./order-cancel-actions";
import {
  sweepReadyOrders,
  sweepExpiredPendingOrders,
} from "./order-sweep-actions";

it("rejects omitted runtime undo states before reading or writing", async () => {
  const result = await revertOrderAdvance(
    "00000000-0000-4000-8000-000000000001",
    undefined as unknown as import("@/lib/types").OrderStatus,
    undefined as unknown as import("@/lib/types").OrderStatus,
    "pending",
  );
  expect(result.success).toBe(false);
  expect(getUserMock).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

// Mock the supabase server client's fluent chain and the vendor gate. Two
// chains hang off `from("orders")`: a read (select→eq→maybeSingle) and a write
// (update→eq→eq→select). `maybeSingle` is set per-test to the "current" order
// row; `updateSelect` returns the updated rows — [] models a concurrent change
// that the status/payment guard filtered out. `from("vendors")` is a separate
// branch (select→eq→maybeSingle) for sweepReadyOrders' board_settings read;
// `update(...)` on the orders branch also exposes a `.eq().lt(...).select(...)`
// chain for the sweep's bulk update (returns the swept ids) alongside the
// existing `.eq().eq().select(...)`. The sweep chain now supports multiple
// `.eq()` calls (for sweepAbandonedPayments which needs 3 filters).
const {
  getUserMock,
  maybeSingle,
  update,
  updateSelect,
  vendorSingle,
  boothSingle,
  sweepLt,
  sweepSelect,
  sweepEqMock,
  sweepInMock,
  sweepBoothsMock,
} = vi.hoisted(() => {
  const updateSelect = vi.fn();
  const sweepSelect = vi.fn();
  const sweepLt = vi.fn(() => ({ select: sweepSelect }));
  const vendorSingle = vi.fn();
  const boothSingle = vi.fn();

  // Create a recursive chain that supports unlimited .eq() calls followed by .lt().
  // All .eq() calls share the same mock (sweepEqMock) so tests can assert on the
  // full filter chain.
  type QueryChain = {
    eq: (...args: unknown[]) => QueryChain;
    in: typeof sweepInMock;
    lt: typeof sweepLt;
    select: typeof updateSelect;
  };
  function createChain(): QueryChain {
    return {
      eq: sweepEqMock,
      in: sweepInMock,
      lt: sweepLt,
      select: updateSelect,
    };
  }
  const sweepEqMock = vi.fn(() => createChain());
  const sweepInMock = vi.fn(() => createChain());
  const sweepBoothsMock = vi.fn();

  return {
    getUserMock: vi.fn(),
    maybeSingle: vi.fn(),
    update: vi.fn(() => createChain()),
    updateSelect,
    vendorSingle,
    boothSingle,
    sweepLt,
    sweepSelect,
    sweepEqMock,
    sweepInMock,
    sweepBoothsMock,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () =>
    Promise.resolve({ from: () => ({ upsert: upsertMock }) }),
  createServerClient: () =>
    Promise.resolve({
      from: (table: string) => {
        if (table === "vendors")
          return {
            select: () => ({ eq: () => ({ maybeSingle: vendorSingle }) }),
          };
        if (table === "booths")
          return {
            select: () => ({
              eq: () =>
                Object.assign(sweepBoothsMock(), {
                  maybeSingle: boothSingle,
                }),
            }),
          };
        return {
          select: () => ({ eq: () => ({ maybeSingle }) }),
          update,
        };
      },
    }),
}));
vi.mock("@/lib/supabase/get-user", () => ({ getUser: getUserMock }));

const { notifyCustomerMock, resolveOrderDisplayMock } = vi.hoisted(() => ({
  notifyCustomerMock: vi.fn(),
  resolveOrderDisplayMock: vi.fn(),
}));
vi.mock("@/lib/order-display", () => ({
  resolveOrderDisplay: resolveOrderDisplayMock,
}));
vi.mock("@/lib/request-origin", () => ({
  requestOrigin: () => Promise.resolve("https://qkit.merqo.io"),
}));
vi.mock("@/lib/merqo/customer-notify", () => ({
  notifyCustomer: notifyCustomerMock,
}));

const { sendOrderReadyPushMock, afterMock } = vi.hoisted(() => ({
  sendOrderReadyPushMock: vi.fn(),
  // Runs the deferred callback at once; a test may queue it instead.
  afterMock: vi.fn((task: () => unknown) => {
    void task();
  }),
}));
vi.mock("@/lib/push/send", () => ({
  sendOrderReadyPush: sendOrderReadyPushMock,
}));
vi.mock("next/server", () => ({ after: afterMock }));

const { recordAuditMock, recordOrderStatusEventMock } = vi.hoisted(() => ({
  recordAuditMock: vi.fn(),
  recordOrderStatusEventMock: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({
  recordAudit: recordAuditMock,
  recordOrderStatusEvent: recordOrderStatusEventMock,
}));

const { recordOrderIncidentMock } = vi.hoisted(() => ({
  recordOrderIncidentMock: vi.fn(),
}));
vi.mock("@/lib/ops-events", () => ({
  recordOrderIncident: recordOrderIncidentMock,
}));

const { recordNotifyFailureMock } = vi.hoisted(() => ({
  recordNotifyFailureMock: vi.fn(),
}));
vi.mock("@/lib/ops-notify-failures", () => ({
  recordNotifyFailure: recordNotifyFailureMock,
}));

// What paykit adds to cancelOrder is covered in payment-recovery.test.ts.
vi.mock("@/lib/paykit/reconcile", () => ({
  reconcileOrder: () => Promise.resolve("unknown"),
}));

const ID = "00000000-0000-4000-8000-000000000001";

const fullSettings = {
  aging_min: 5,
  overdue_min: 10,
  sound_id: "chime",
  desktop_notify: false,
  undo_seconds: 4,
  daily_order_number_reset: false,
  show_wait_estimate: true,
  default_prep_minutes: null,
  ready_auto_clear_min: 3,
};

beforeEach(() => {
  notifyPrintkitMock.mockReset().mockResolvedValue(undefined);
  getUserMock.mockReset().mockResolvedValue({ id: "v1" });
  maybeSingle.mockReset();
  update.mockClear();
  // Default: the guarded UPDATE matched its row (1 row back).
  updateSelect
    .mockReset()
    .mockResolvedValue({ data: [{ id: ID }], error: null });
  // board_settings is always the full object in the DB (0065_ready_auto_clear
  // sets a complete JSONB default) — boardSettingsSchema validates all its
  // fields, not just ready_auto_clear_min, so the mock must be complete too.
  boothSingle.mockReset().mockResolvedValue({ data: null });
  resolveOrderDisplayMock.mockReset().mockResolvedValue(null);
  vendorSingle.mockReset().mockResolvedValue({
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
        ready_auto_clear_min: 3,
      },
    },
  });
  sweepEqMock.mockClear();
  sweepInMock.mockClear();
  sweepBoothsMock
    .mockReset()
    .mockResolvedValue({ data: [{ id: "b1" }, { id: "b2" }] });
  sweepLt.mockClear();
  sweepSelect.mockReset().mockResolvedValue({ data: [], error: null });
  recordAuditMock.mockReset().mockResolvedValue(undefined);
  recordOrderStatusEventMock.mockReset().mockResolvedValue(undefined);
  recordOrderIncidentMock.mockReset().mockResolvedValue(undefined);
  notifyCustomerMock.mockReset().mockResolvedValue(null);
  recordNotifyFailureMock.mockReset();
  upsertMock.mockReset().mockResolvedValue({ error: null });
  sendOrderReadyPushMock.mockReset().mockResolvedValue(undefined);
  afterMock.mockClear();
});

describe("advanceOrder", () => {
  it("does not complete an order made ready before a stale Mark Ready request", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "ready", payment_status: "claimed" },
      error: null,
    });
    const result = await advanceOrder(ID, "preparing");
    expect(result.success).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(recordOrderStatusEventMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed expected status before database access", async () => {
    const result = await advanceOrder(
      ID,
      "invalid" as unknown as import("@/lib/types").OrderStatus,
    );
    expect(result.success).toBe(false);
    expect(getUserMock).not.toHaveBeenCalled();
  });

  it("advances preparing → ready and stamps ready_at", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    const res = await advanceOrder(ID);
    expect(res).toEqual({ success: true, status: "ready" });
    expect(update).toHaveBeenCalledWith({
      status: "ready",
      ready_at: expect.any(String),
    });
    expect(sweepEqMock).toHaveBeenCalledWith("id", ID);
    expect(sweepEqMock).toHaveBeenCalledWith("status", "preparing");
  });

  it.each(["pending", "claimed"])(
    "completes without confirming a %s payment",
    async (paymentStatus) => {
      maybeSingle.mockResolvedValue({
        data: { id: ID, status: "ready", payment_status: paymentStatus },
      });
      const res = await advanceOrder(ID);
      expect(res).toEqual({ success: true, status: "completed" });
      expect(update).toHaveBeenCalledWith({
        status: "completed",
        completed_at: expect.any(String),
      });
    },
  );

  it("rejects an order with no legal forward move", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "completed", payment_status: "confirmed" },
    });
    const res = await advanceOrder(ID);
    expect(res.success).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("notifies the customer via Telegram when advancing to ready", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    await advanceOrder(ID);
    expect(notifyCustomerMock).toHaveBeenCalledWith(
      "v1",
      `qkit:${ID}`,
      "✅ Your order is ready!",
      undefined,
    );
  });

  it("sends the web push after responding when advancing to ready", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    await advanceOrder(ID);
    expect(afterMock).toHaveBeenCalledTimes(1);
    expect(sendOrderReadyPushMock).toHaveBeenCalledWith(ID);
  });

  it("still succeeds when the web push rejects", async () => {
    sendOrderReadyPushMock.mockRejectedValueOnce(new Error("push down"));
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    const res = await advanceOrder(ID);
    expect(res).toEqual({ success: true, status: "ready" });
  });

  it("does not wait for the web push before returning", async () => {
    let deferred: (() => unknown) | null = null;
    afterMock.mockImplementationOnce((task: () => unknown) => {
      deferred = task;
    });
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    const res = await advanceOrder(ID);
    expect(res).toEqual({ success: true, status: "ready" });
    expect(sendOrderReadyPushMock).not.toHaveBeenCalled();
    expect(deferred).not.toBeNull();
  });

  it("still returns success when scheduling the web push throws", async () => {
    afterMock.mockImplementationOnce(() => {
      throw new Error("no request scope");
    });
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    const res = await advanceOrder(ID);
    expect(res).toEqual({ success: true, status: "ready" });
    expect(notifyCustomerMock).toHaveBeenCalled();
  });

  it("sends the web push even when the vendor turned off the Telegram ping", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    vendorSingle.mockResolvedValue({
      data: { board_settings: { customer_telegram_notify_enabled: false } },
    });
    await advanceOrder(ID);
    expect(sendOrderReadyPushMock).toHaveBeenCalledWith(ID);
  });

  it("does not send the web push for other transitions", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "ready", payment_status: "claimed" },
    });
    await advanceOrder(ID);
    expect(sendOrderReadyPushMock).not.toHaveBeenCalled();
  });

  it.each([
    ["a failed call", null, 1],
    ["a customer who never connected", { sent: false, delivered: null }, 0],
    ["a sent message", { sent: true, delivered: true }, 0],
  ])("records only a failure: %s", async (_name, result, times) => {
    notifyCustomerMock.mockResolvedValue(result);
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        booth_id: "booth-1",
        status: "preparing",
        payment_status: "confirmed",
      },
    });
    expect((await advanceOrder(ID)).success).toBe(true);
    expect(recordNotifyFailureMock).toHaveBeenCalledTimes(times);
    if (times)
      expect(recordNotifyFailureMock).toHaveBeenCalledWith(
        "telegram_customer",
        { orderId: ID, boothId: "booth-1", vendorId: "v1" },
      );
  });

  describe("Telegram ready tracking", () => {
    const TRACKED = {
      id: ID,
      booth_id: "b1",
      order_number: "12",
      access_token: "tok",
      status: "preparing",
      payment_status: "not_required",
    };

    it("sends the order number, booth name and a Track order button", async () => {
      maybeSingle.mockResolvedValue({ data: TRACKED });
      boothSingle.mockResolvedValue({ data: { name: "Kopi Cart" } });
      await advanceOrder(ID);
      expect(notifyCustomerMock).toHaveBeenCalledWith(
        "v1",
        `qkit:${ID}`,
        "✅ Order #12 is ready!\nCollect it at Kopi Cart.",
        {
          text: "Track order",
          url: "https://qkit.merqo.io/order/b1/12?t=tok&src=tg",
        },
      );
    });

    it("keeps the order number as stored, leading zeros included", async () => {
      maybeSingle.mockResolvedValue({
        data: { ...TRACKED, order_number: "013" },
      });
      boothSingle.mockResolvedValue({ data: { name: "Kopi Cart" } });
      await advanceOrder(ID);
      expect(notifyCustomerMock.mock.calls[0][2]).toBe(
        "✅ Order #013 is ready!\nCollect it at Kopi Cart.",
      );
    });

    it("uses the daily-reset display number in the text but the raw number in the button", async () => {
      maybeSingle.mockResolvedValue({
        data: {
          ...TRACKED,
          order_number: "0015",
          created_at: "2026-10-14T01:15:00.000Z",
        },
      });
      boothSingle.mockResolvedValue({ data: { name: "Kopi Cart" } });
      resolveOrderDisplayMock.mockResolvedValue("001");
      await advanceOrder(ID);
      expect(resolveOrderDisplayMock).toHaveBeenCalledWith(
        expect.anything(),
        "b1",
        "v1",
        { orderNumber: "0015", createdAt: "2026-10-14T01:15:00.000Z" },
      );
      expect(notifyCustomerMock.mock.calls[0][2]).toBe(
        "✅ Order #001 is ready!\nCollect it at Kopi Cart.",
      );
      expect(notifyCustomerMock.mock.calls[0][3].url).toContain(
        "/order/b1/0015?",
      );
    });

    it("shows the raw number when daily reset is off", async () => {
      maybeSingle.mockResolvedValue({
        data: {
          ...TRACKED,
          order_number: "0015",
          created_at: "2026-10-14T01:15:00.000Z",
        },
      });
      resolveOrderDisplayMock.mockResolvedValue("0015");
      await advanceOrder(ID);
      expect(notifyCustomerMock.mock.calls[0][2]).toBe(
        "✅ Order #0015 is ready!",
      );
    });

    it("falls back to the raw number when the display lookup throws", async () => {
      maybeSingle.mockResolvedValue({
        data: {
          ...TRACKED,
          order_number: "0015",
          created_at: "2026-10-14T01:15:00.000Z",
        },
      });
      resolveOrderDisplayMock.mockRejectedValue(new Error("db down"));
      await advanceOrder(ID);
      expect(notifyCustomerMock.mock.calls[0][2]).toBe(
        "✅ Order #0015 is ready!",
      );
    });

    it("drops the second line when the booth has no name", async () => {
      maybeSingle.mockResolvedValue({ data: TRACKED });
      await advanceOrder(ID);
      expect(notifyCustomerMock.mock.calls[0][2]).toBe(
        "✅ Order #12 is ready!",
      );
    });

    it("sends no button without an access token", async () => {
      maybeSingle.mockResolvedValue({
        data: { ...TRACKED, access_token: null },
      });
      boothSingle.mockResolvedValue({ data: { name: "Kopi Cart" } });
      await advanceOrder(ID);
      expect(notifyCustomerMock.mock.calls[0][3]).toBeUndefined();
    });

    it("falls back to a generic line without an order number", async () => {
      maybeSingle.mockResolvedValue({
        data: { ...TRACKED, order_number: null },
      });
      boothSingle.mockResolvedValue({ data: { name: "Kopi Cart" } });
      await advanceOrder(ID);
      expect(notifyCustomerMock).toHaveBeenCalledWith(
        "v1",
        `qkit:${ID}`,
        "✅ Your order is ready!",
        undefined,
      );
    });

    it("records a delivered row when merqo reports sent and delivered", async () => {
      maybeSingle.mockResolvedValue({ data: TRACKED });
      notifyCustomerMock.mockResolvedValue({ sent: true, delivered: true });
      await advanceOrder(ID);
      expect(upsertMock).toHaveBeenCalledWith(
        expect.objectContaining({
          order_id: ID,
          vendor_id: "v1",
          booth_id: "b1",
          delivered_at: expect.any(String),
        }),
        { onConflict: "order_id" },
      );
    });

    it("leaves delivered_at empty when delivery is unknown", async () => {
      maybeSingle.mockResolvedValue({ data: TRACKED });
      notifyCustomerMock.mockResolvedValue({ sent: true, delivered: null });
      await advanceOrder(ID);
      expect(upsertMock).toHaveBeenCalledWith(
        expect.objectContaining({ delivered_at: null }),
        { onConflict: "order_id" },
      );
    });

    it("writes nothing when the message was not sent", async () => {
      maybeSingle.mockResolvedValue({ data: TRACKED });
      notifyCustomerMock.mockResolvedValue({ sent: false, delivered: null });
      await advanceOrder(ID);
      expect(upsertMock).not.toHaveBeenCalled();
    });

    it("still returns success when the tracking write fails", async () => {
      maybeSingle.mockResolvedValue({ data: TRACKED });
      notifyCustomerMock.mockResolvedValue({ sent: true, delivered: true });
      upsertMock.mockRejectedValue(new Error("db down"));
      await expect(advanceOrder(ID)).resolves.toEqual({
        success: true,
        status: "ready",
      });
    });
  });

  it("still returns success when notifyCustomer rejects", async () => {
    notifyCustomerMock.mockRejectedValue(new Error("merqo down"));
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    const res = await advanceOrder(ID);
    expect(res).toEqual({ success: true, status: "ready" });
  });

  it("preserves the committed advance if notification preference lookup rejects", async () => {
    vendorSingle.mockRejectedValueOnce(new Error("database disconnected"));
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    await expect(advanceOrder(ID)).resolves.toEqual({
      success: true,
      status: "ready",
    });
    expect(notifyCustomerMock).not.toHaveBeenCalled();
  });

  it("does not notify when advancing to a status other than ready", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "pending", payment_status: "not_required" },
    });
    const res = await advanceOrder(ID);
    expect(res).toEqual({ success: true, status: "preparing" });
    expect(notifyCustomerMock).not.toHaveBeenCalled();
  });

  it("does not notify a second time when advancing from ready to completed", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "ready", payment_status: "claimed" },
    });
    await advanceOrder(ID);
    expect(notifyCustomerMock).not.toHaveBeenCalled();
  });

  it("does not notify when the vendor has disabled the customer notification", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    vendorSingle.mockResolvedValue({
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
          ready_auto_clear_min: 3,
          customer_telegram_notify_enabled: false,
        },
      },
    });
    const res = await advanceOrder(ID);
    expect(res).toEqual({ success: true, status: "ready" });
    expect(notifyCustomerMock).not.toHaveBeenCalled();
  });

  it("still notifies when customer_telegram_notify_enabled is explicitly true", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    vendorSingle.mockResolvedValue({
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
          ready_auto_clear_min: 3,
          customer_telegram_notify_enabled: true,
        },
      },
    });
    await advanceOrder(ID);
    expect(notifyCustomerMock).toHaveBeenCalledWith(
      "v1",
      `qkit:${ID}`,
      "✅ Your order is ready!",
      undefined,
    );
  });

  it("still notifies when the vendor has no board_settings row at all (defaults true, backward compat)", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    vendorSingle.mockResolvedValue({ data: null });
    await advanceOrder(ID);
    expect(notifyCustomerMock).toHaveBeenCalledWith(
      "v1",
      `qkit:${ID}`,
      "✅ Your order is ready!",
      undefined,
    );
  });

  it("rejects an invalid order id before touching the DB", async () => {
    const res = await advanceOrder("not-a-uuid");
    expect(res.success).toBe(false);
    expect(getUserMock).not.toHaveBeenCalled();
  });

  it("rejects when not signed in", async () => {
    getUserMock.mockResolvedValue(null);
    const res = await advanceOrder(ID);
    expect(res.success).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("reports a refresh when the status changed concurrently (0 rows)", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    // The guarded UPDATE matched nothing — another action moved the order.
    updateSelect.mockResolvedValue({ data: [], error: null });
    const res = await advanceOrder(ID);
    expect(res).toEqual({
      success: false,
      error: "Order changed. Please refresh.",
    });
  });
});

describe("revertOrderAdvance payment isolation", () => {
  it.each(["pending", "claimed"] as const)(
    "preserves concurrent payment confirmation when the previous payment was %s",
    async (previousPayment) => {
      maybeSingle.mockResolvedValue({
        data: { id: ID, status: "completed", payment_status: "confirmed" },
      });
      expect(
        await revertOrderAdvance(ID, "ready", "completed", previousPayment),
      ).toEqual({ success: true, status: "ready" });
      // The ready timer restarts, or the auto-clear sweep completes it again.
      expect(update).toHaveBeenCalledExactlyOnceWith({
        status: "ready",
        completed_at: null,
        ready_at: expect.any(String),
        auto_completed: false,
      });
      expect(sweepEqMock).toHaveBeenCalledWith("id", ID);
      expect(sweepEqMock).toHaveBeenCalledWith("status", "completed");
    },
  );
});

describe("revertOrderAdvance other steps", () => {
  it.each([
    ["preparing", "ready", { status: "preparing", ready_at: null }],
    ["pending", "preparing", { status: "pending" }],
  ] as const)("back to %s from %s", async (to, from, patch) => {
    maybeSingle.mockResolvedValue({ data: { id: ID, status: from } });
    expect((await revertOrderAdvance(ID, to, from, "pending")).success).toBe(
      true,
    );
    expect(update).toHaveBeenCalledExactlyOnceWith(patch);
  });
});

describe("fulfillment leaves payment state alone", () => {
  const writtenPatches = () =>
    update.mock.calls.map(
      (call: unknown[]) => call[0] as Record<string, unknown>,
    );

  it.each([
    ["pending", "pending"],
    ["pending", "claimed"],
    ["preparing", "not_required"],
    ["ready", "claimed"],
  ] as const)(
    "advancing %s with %s payment writes no payment fields",
    async (status, paymentStatus) => {
      maybeSingle.mockResolvedValue({
        data: { id: ID, status, payment_status: paymentStatus },
      });
      const res = await advanceOrder(ID);
      expect(res.success).toBe(true);
      expect(update).toHaveBeenCalledTimes(1);
      for (const patch of writtenPatches()) {
        expect(Object.keys(patch).filter((k) => k.includes("payment"))).toEqual(
          [],
        );
      }
    },
  );

  it("undoing a completion writes no payment fields", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "completed", payment_status: "claimed" },
    });
    const res = await revertOrderAdvance(ID, "ready", "completed", "claimed");
    expect(res.success).toBe(true);
    for (const patch of writtenPatches()) {
      expect(Object.keys(patch).filter((k) => k.includes("payment"))).toEqual(
        [],
      );
    }
  });

  it("cancelling writes only the status", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "claimed" },
    });
    const res = await cancelOrder(ID);
    expect(res.success).toBe(true);
    expect(writtenPatches()).toEqual([
      { status: "cancelled", cancel_reason: "vendor" },
    ]);
  });
});

describe("cancelOrder", () => {
  it("cancels a live order", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "pending" },
    });
    const res = await cancelOrder(ID);
    expect(res).toEqual({ success: true });
    expect(update).toHaveBeenCalledWith({
      status: "cancelled",
      cancel_reason: "vendor",
    });
  });

  it("rejects a terminal order", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "completed", payment_status: "confirmed" },
    });
    const res = await cancelOrder(ID);
    expect(res.success).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects a paid (confirmed-payment) live order — no refund rail", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "confirmed" },
    });
    const res = await cancelOrder(ID);
    expect(res).toEqual({
      success: false,
      error: "Paid orders can't be cancelled. Refund the customer directly.",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("reports a refresh when the order advanced concurrently (0 rows)", async () => {
    // A cancellable (non-confirmed-payment) order that reaches the guarded
    // UPDATE, which then matches nothing because it moved concurrently.
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "ready", payment_status: "claimed" },
    });
    updateSelect.mockResolvedValue({ data: [], error: null });
    const res = await cancelOrder(ID);
    expect(res).toEqual({
      success: false,
      error: "Order changed. Please refresh.",
    });
  });

  it("allows cancelling an order the auto-clear sweep completed before the vendor could", async () => {
    // sweepReadyOrders beat the vendor's own cancel tap to it -- this is the
    // one exception to "terminal orders can't be cancelled", since the sweep
    // isn't a deliberate vendor decision the way a manual "Mark Picked Up" is.
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        status: "completed",
        payment_status: "pending",
        auto_completed: true,
      },
    });
    const res = await cancelOrder(ID);
    expect(res).toEqual({ success: true });
    expect(update).toHaveBeenCalledWith({
      status: "cancelled",
      cancel_reason: "vendor",
      auto_completed: false,
      completed_at: null,
    });
  });

  it("still rejects a manually-completed order (auto_completed false)", async () => {
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        status: "completed",
        payment_status: "pending",
        auto_completed: false,
      },
    });
    const res = await cancelOrder(ID);
    expect(res).toEqual({ success: false, error: "Order is already closed" });
    expect(update).not.toHaveBeenCalled();
  });

  it("still rejects an auto-completed order once payment is confirmed", async () => {
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        status: "completed",
        payment_status: "confirmed",
        auto_completed: true,
      },
    });
    const res = await cancelOrder(ID);
    expect(res).toEqual({
      success: false,
      error: "Paid orders can't be cancelled. Refund the customer directly.",
    });
    expect(update).not.toHaveBeenCalled();
  });
});

describe("bumpOrder", () => {
  it("bumps a live order to the front of its status lane", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    const res = await bumpOrder(ID);
    expect(res).toEqual({ success: true });
    expect(update).toHaveBeenCalledWith({
      priority_bumped_at: expect.any(String),
    });
  });

  it("rejects a terminal order", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "completed", payment_status: "confirmed" },
    });
    const res = await bumpOrder(ID);
    expect(res.success).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects an invalid order id before touching the DB", async () => {
    const res = await bumpOrder("not-a-uuid");
    expect(res.success).toBe(false);
    expect(getUserMock).not.toHaveBeenCalled();
  });

  it("reports a refresh when the order changed concurrently (0 rows)", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "preparing", payment_status: "not_required" },
    });
    updateSelect.mockResolvedValue({ data: [], error: null });
    const res = await bumpOrder(ID);
    expect(res).toEqual({
      success: false,
      error: "Order changed. Please refresh.",
    });
  });
});

describe("restoreAutoCompleted", () => {
  it("restores an auto-cleared order back to ready", async () => {
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        status: "completed",
        payment_status: "not_required",
        auto_completed: true,
      },
    });
    const res = await restoreAutoCompleted(ID);
    expect(res).toEqual({ success: true, status: "ready" });
    expect(update).toHaveBeenCalledWith({
      status: "ready",
      ready_at: expect.any(String),
      completed_at: null,
      auto_completed: false,
    });
  });

  it("rejects an order the vendor completed manually", async () => {
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        status: "completed",
        payment_status: "not_required",
        auto_completed: false,
      },
    });
    const res = await restoreAutoCompleted(ID);
    expect(res.success).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects an order that isn't completed at all", async () => {
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        status: "ready",
        payment_status: "not_required",
        auto_completed: false,
      },
    });
    const res = await restoreAutoCompleted(ID);
    expect(res.success).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("reports a refresh when the order changed concurrently (0 rows)", async () => {
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        status: "completed",
        payment_status: "not_required",
        auto_completed: true,
      },
    });
    updateSelect.mockResolvedValue({ data: [], error: null });
    const res = await restoreAutoCompleted(ID);
    expect(res).toEqual({
      success: false,
      error: "Order changed. Please refresh.",
    });
  });
});

describe("sweepReadyOrders", () => {
  it("sweeps ready orders older than the vendor's configured minutes", async () => {
    sweepSelect.mockResolvedValue({ data: [{ id: ID }], error: null });
    await sweepReadyOrders();
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "completed", auto_completed: true }),
    );
    expect(sweepLt).toHaveBeenCalledWith("ready_at", expect.any(String));
  });

  it("only sweeps booths without self-checkout pickup", async () => {
    sweepSelect.mockResolvedValue({ data: [], error: null });
    await sweepReadyOrders();
    expect(sweepInMock).toHaveBeenCalledWith("booth_id", ["b1", "b2"]);
  });

  it("makes no update when every booth has self-checkout pickup on", async () => {
    sweepBoothsMock.mockResolvedValue({ data: [] });
    await sweepReadyOrders();
    expect(update).not.toHaveBeenCalled();
  });

  it("makes no update when the booth lookup fails", async () => {
    sweepBoothsMock.mockResolvedValue({
      data: null,
      error: { message: "boom" },
    });
    await sweepReadyOrders();
    expect(update).not.toHaveBeenCalled();
  });

  it("records an order_status_events row for each swept order, but no admin_audit entry", async () => {
    const OTHER = "00000000-0000-4000-8000-000000000002";
    sweepSelect.mockResolvedValue({
      data: [{ id: ID }, { id: OTHER }],
      error: null,
    });
    await sweepReadyOrders();
    expect(recordOrderStatusEventMock).toHaveBeenCalledTimes(2);
    expect(recordOrderStatusEventMock).toHaveBeenCalledWith({
      order_id: ID,
      from_status: "ready",
      to_status: "completed",
      actor: "v1",
    });
    expect(recordOrderStatusEventMock).toHaveBeenCalledWith({
      order_id: OTHER,
      from_status: "ready",
      to_status: "completed",
      actor: "v1",
    });
    expect(recordAuditMock).not.toHaveBeenCalled();
  });

  it("records nothing when no order was old enough to sweep", async () => {
    sweepSelect.mockResolvedValue({ data: [], error: null });
    await sweepReadyOrders();
    expect(recordOrderStatusEventMock).not.toHaveBeenCalled();
  });

  it("logs and stops without recording anything when the sweep update errors", async () => {
    sweepSelect.mockResolvedValue({ data: null, error: { message: "boom" } });
    await sweepReadyOrders();
    expect(recordOrderStatusEventMock).not.toHaveBeenCalled();
  });

  it("does nothing when the vendor has disabled the sweep (null)", async () => {
    vendorSingle.mockResolvedValue({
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
          ready_auto_clear_min: null,
        },
      },
    });
    await sweepReadyOrders();
    expect(sweepLt).not.toHaveBeenCalled();
  });

  it("does nothing when not signed in", async () => {
    getUserMock.mockResolvedValue(null);
    await sweepReadyOrders();
    expect(vendorSingle).not.toHaveBeenCalled();
  });
});

describe("print dispatch after vendor actions", () => {
  const boothId = "00000000-0000-4000-8000-000000000002";
  it.each(["pending", "confirmed"])(
    "starts a non-payment %s order before printing",
    async (status) => {
      maybeSingle.mockResolvedValue({
        data: {
          id: ID,
          booth_id: boothId,
          order_number: "0007",
          status,
          payment_status: "not_required",
        },
      });
      expect(await advanceOrder(ID)).toEqual({
        success: true,
        status: "preparing",
      });
      expect(notifyPrintkitMock).toHaveBeenCalledWith(boothId, "0007");
      expect(update.mock.invocationCallOrder[0]).toBeLessThan(
        notifyPrintkitMock.mock.invocationCallOrder[0],
      );
    },
  );
  it("does not print when vendor Start loses a race", async () => {
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        booth_id: boothId,
        order_number: "0007",
        status: "pending",
        payment_status: "not_required",
      },
    });
    updateSelect.mockResolvedValue({ data: [], error: null });
    expect((await advanceOrder(ID)).success).toBe(false);
    expect(notifyPrintkitMock).not.toHaveBeenCalled();
  });
});

describe("reprintLabel outcomes", () => {
  beforeEach(() => {
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        booth_id: "b1",
        order_number: "0007",
        status: "preparing",
        payment_status: "not_required",
      },
    });
  });

  it.each([
    { status: "queued" },
    { status: "skipped", reason: "already_queued" },
  ])("succeeds for %o", async (outcome) => {
    notifyPrintkitMock.mockResolvedValue(outcome);
    expect(await reprintLabel(ID)).toEqual({ success: true });
    expect(notifyPrintkitMock).toHaveBeenCalledWith("b1", "0007", {
      requeue: true,
    });
  });

  it("says when PrintKit already printed the label", async () => {
    notifyPrintkitMock.mockResolvedValue({ status: "printed" });
    expect(await reprintLabel(ID)).toEqual({
      success: true,
      notice: "PrintKit says this label already printed.",
    });
  });

  it("does not claim a retried label was sent", async () => {
    notifyPrintkitMock.mockResolvedValue({ status: "retried" });
    expect(await reprintLabel(ID)).toEqual({
      success: true,
      notice: expect.stringMatching(/asked printkit again.*history/i),
    });
  });

  it.each([
    ["failed", "refused_again", /Reprint it from PrintKit's History/],
    ["skipped", "printing_off", /printing is off/i],
    ["skipped", "no_plan", /not included in your plan/i],
    ["skipped", "not_printable", /confirm payment or start it/i],
    ["skipped", "order_closed", /cancelled or completed/i],
    ["skipped", "test_order", /test orders/i],
    ["skipped", "nothing_to_print", /no items/i],
    ["failed", "invalid_items", /by hand/i],
    ["failed", "unreachable", /could not reach printkit/i],
    ["failed", "not_entitled", /PrintKit says your plan/],
    ["failed", "error", /could not send the label/i],
    ["failed", "expired", /too old to reprint/i],
  ])("explains %s %s", async (status, reason, message) => {
    notifyPrintkitMock.mockResolvedValue({ status, reason });
    expect(await reprintLabel(ID)).toEqual({
      success: false,
      error: expect.stringMatching(message),
    });
  });
});

describe("action_error incidents", () => {
  const dbError = () =>
    updateSelect.mockResolvedValue({ data: null, error: { message: "boom" } });
  const order = (overrides: Record<string, unknown>) =>
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        booth_id: "b1",
        order_number: "0001",
        status: "preparing",
        payment_status: "pending",
        auto_completed: false,
        total_cents: 800,
        created_at: new Date().toISOString(),
        ...overrides,
      },
      error: null,
    });

  it.each([
    ["advanceOrder", () => (order({}), dbError()), () => advanceOrder(ID)],
    [
      "revertOrderAdvance",
      () => (order({ status: "ready" }), dbError()),
      () => revertOrderAdvance(ID, "preparing", "ready", "pending"),
    ],
    [
      "restoreAutoCompleted",
      () => (order({ status: "completed", auto_completed: true }), dbError()),
      () => restoreAutoCompleted(ID),
    ],
    ["bumpOrder", () => (order({}), dbError()), () => bumpOrder(ID)],
    ["cancelOrder", () => (order({}), dbError()), () => cancelOrder(ID)],
  ])(
    "%s records an action_error on a generic failure",
    async (name, arrange, act) => {
      arrange();
      const res = await act();
      expect(res.success).toBe(false);
      expect(recordOrderIncidentMock).toHaveBeenCalledWith(
        "action_error",
        ID,
        name,
      );
    },
  );

  it("records nothing for a failure the vendor can act on", async () => {
    order({});
    updateSelect.mockResolvedValue({ data: [], error: null });
    const res = await advanceOrder(ID);
    expect(res).toEqual({
      success: false,
      error: "Order changed. Please refresh.",
    });
    expect(recordOrderIncidentMock).not.toHaveBeenCalled();
  });
});

describe("markOrderNoShow", () => {
  it("cancels a ready order as no_show and logs event and audit", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "ready", payment_status: "not_required" },
    });
    const res = await markOrderNoShow(ID);
    expect(res).toEqual({ success: true });
    expect(update).toHaveBeenCalledWith({
      status: "cancelled",
      cancel_reason: "no_show",
      auto_completed: false,
      completed_at: null,
    });
    expect(recordOrderStatusEventMock).toHaveBeenCalledWith({
      order_id: ID,
      from_status: "ready",
      to_status: "cancelled",
      actor: "v1",
    });
    expect(recordAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "no_show_order", target_id: ID }),
    );
  });

  it("allows an order the ready auto-clear just completed", async () => {
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        status: "completed",
        payment_status: "not_required",
        auto_completed: true,
      },
    });
    const res = await markOrderNoShow(ID);
    expect(res).toEqual({ success: true });
    expect(sweepEqMock).toHaveBeenCalledWith("status", "completed");
  });

  it.each(["pending", "preparing", "cancelled"] as const)(
    "rejects a %s order",
    async (status) => {
      maybeSingle.mockResolvedValue({
        data: { id: ID, status, payment_status: "not_required" },
      });
      const res = await markOrderNoShow(ID);
      expect(res.success).toBe(false);
      expect(update).not.toHaveBeenCalled();
    },
  );

  it("rejects a vendor-completed order", async () => {
    maybeSingle.mockResolvedValue({
      data: {
        id: ID,
        status: "completed",
        payment_status: "not_required",
        auto_completed: false,
      },
    });
    const res = await markOrderNoShow(ID);
    expect(res.success).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects a paid order", async () => {
    maybeSingle.mockResolvedValue({
      data: { id: ID, status: "ready", payment_status: "confirmed" },
    });
    const res = await markOrderNoShow(ID);
    expect(res.success).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it.each(["pending", "claimed"] as const)(
    "rejects an order whose payment is %s",
    async (payment_status) => {
      maybeSingle.mockResolvedValue({
        data: { id: ID, status: "ready", payment_status },
      });
      const res = await markOrderNoShow(ID);
      expect(res.success).toBe(false);
      expect(update).not.toHaveBeenCalled();
    },
  );

  it("rejects an invalid id", async () => {
    const res = await markOrderNoShow("nope");
    expect(res.success).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });
});

describe("sweepExpiredPendingOrders", () => {
  it("expires only pending, not_required, qr orders past the window", async () => {
    sweepSelect.mockResolvedValue({ data: [{ id: ID }], error: null });
    await sweepExpiredPendingOrders();
    expect(update).toHaveBeenCalledWith({
      status: "cancelled",
      cancel_reason: "expired",
    });
    expect(sweepEqMock).toHaveBeenCalledWith("status", "pending");
    expect(sweepEqMock).toHaveBeenCalledWith("payment_status", "not_required");
    expect(sweepEqMock).toHaveBeenCalledWith("source", "qr");
    expect(sweepLt).toHaveBeenCalledWith("created_at", expect.any(String));
    expect(recordOrderStatusEventMock).toHaveBeenCalledWith({
      order_id: ID,
      from_status: "pending",
      to_status: "cancelled",
      actor: "v1",
    });
  });

  it("uses the vendor's configured window", async () => {
    vendorSingle.mockResolvedValue({
      data: { board_settings: { ...fullSettings, pending_expire_min: 10 } },
    });
    const before = Date.now();
    await sweepExpiredPendingOrders();
    const cutoff = new Date(
      (sweepLt.mock.calls[0] as unknown as [string, string])[1],
    ).getTime();
    expect(before - cutoff).toBeGreaterThanOrEqual(10 * 60_000 - 1000);
    expect(before - cutoff).toBeLessThan(11 * 60_000);
  });

  it("does nothing when the vendor turned expiry off (null)", async () => {
    vendorSingle.mockResolvedValue({
      data: { board_settings: { ...fullSettings, pending_expire_min: null } },
    });
    await sweepExpiredPendingOrders();
    expect(update).not.toHaveBeenCalled();
    expect(recordOrderStatusEventMock).not.toHaveBeenCalled();
  });

  it("defaults to 30 minutes when the key is missing", async () => {
    const before = Date.now();
    await sweepExpiredPendingOrders();
    const cutoff = new Date(
      (sweepLt.mock.calls[0] as unknown as [string, string])[1],
    ).getTime();
    expect(before - cutoff).toBeGreaterThanOrEqual(30 * 60_000 - 1000);
    expect(before - cutoff).toBeLessThan(31 * 60_000);
  });

  it("still expires when an unrelated board setting is malformed", async () => {
    vendorSingle.mockResolvedValue({
      data: { board_settings: { ready_auto_clear_min: "soon" } },
    });
    await sweepExpiredPendingOrders();
    expect(update).toHaveBeenCalledWith({
      status: "cancelled",
      cancel_reason: "expired",
    });
  });

  it("logs and records nothing when the update errors", async () => {
    sweepSelect.mockResolvedValue({ data: null, error: { message: "boom" } });
    await sweepExpiredPendingOrders();
    expect(recordOrderStatusEventMock).not.toHaveBeenCalled();
  });
});
