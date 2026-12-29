import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { notifyPrintkit, notifyVendorTelegram } from "./notify";

const {
  boothsMaybeSingle,
  ordersMaybeSingle,
  updateMock,
  updateFilters,
  createPrintJobMock,
  requeuePrintJobMock,
  updateResult,
  countResult,
} = vi.hoisted(() => {
  const updateFilters: unknown[][] = [];
  const updateResult = vi.fn();
  const updateMock = vi.fn((..._patch: unknown[]) => {
    const node = {
      in: (...args: unknown[]) => {
        updateFilters.push(args);
        return node;
      },
      eq: (...args: unknown[]) => {
        updateFilters.push(args);
        return node;
      },
      is: (...args: unknown[]) => {
        updateFilters.push(["is", ...args]);
        return node;
      },
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve(updateResult()).then(resolve),
    };
    return node;
  });
  return {
    boothsMaybeSingle: vi.fn(),
    ordersMaybeSingle: vi.fn(),
    updateMock,
    updateFilters,
    createPrintJobMock: vi.fn(),
    requeuePrintJobMock: vi.fn(),
    updateResult,
    countResult: vi.fn(),
  };
});

function readChain(maybeSingle: () => unknown) {
  const node = {
    eq: () => node,
    gte: () => node,
    lt: () => node,
    not: () => node,
    maybeSingle,
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve(countResult()).then(resolve),
  };
  return node;
}

const { configuredMock, recordNotifyFailureMock } = vi.hoisted(() => ({
  configuredMock: vi.fn(),
  recordNotifyFailureMock: vi.fn(),
}));
beforeEach(() => {
  configuredMock.mockReset().mockReturnValue(true);
  recordNotifyFailureMock.mockReset();
});

const { counterOpsMock } = vi.hoisted(() => ({ counterOpsMock: vi.fn() }));
vi.mock("@/lib/counter-ops", () => ({ vendorHasCounterOps: counterOpsMock }));
beforeEach(() => {
  counterOpsMock.mockReset().mockResolvedValue(true);
});

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () =>
    Promise.resolve({
      from: (table: string) =>
        table === "booths"
          ? { select: () => readChain(boothsMaybeSingle) }
          : { select: () => readChain(ordersMaybeSingle), update: updateMock },
    }),
}));
vi.mock("@/lib/printkit/client", () => ({
  createPrintJob: createPrintJobMock,
  requeuePrintJob: requeuePrintJobMock,
  printkitConfigured: configuredMock,
}));
vi.mock("@/lib/ops-notify-failures", () => ({
  recordNotifyFailure: recordNotifyFailureMock,
}));
vi.mock("@/lib/daily-order-number", () => ({
  vendorFacingOrderNumber: () => Promise.resolve("007"),
}));
vi.mock("@/lib/merqo/customer-notify", () => ({ notifyVendor: vi.fn() }));

const BOOTH = "00000000-0000-4000-8000-000000000001";
let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  updateMock.mockClear();
  updateFilters.length = 0;
  updateResult.mockReset().mockReturnValue({ error: null });
  requeuePrintJobMock.mockReset();
  boothsMaybeSingle
    .mockReset()
    .mockResolvedValue({ data: { vendor_id: "v1", print_enabled: true } });
  ordersMaybeSingle.mockReset().mockResolvedValue({
    data: {
      id: "o1",
      customer_name: "Ann",
      items: [
        { name: "Kopi", quantity: 2 },
        { name: "Tea", quantity: 1 },
      ],
      status: "preparing",
      payment_status: "confirmed",
      created_at: "2026-12-10T02:00:00.000Z",
    },
  });
  countResult.mockReset().mockReturnValue({ count: 2, error: null });
  createPrintJobMock
    .mockReset()
    .mockResolvedValue({ ok: true, data: { id: "job1" } });
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  errorSpy.mockRestore();
});

describe("notifyPrintkit run more than once for one order", () => {
  it("logs why the queued write did not land", async () => {
    updateResult.mockReturnValue({ error: { code: "57014", message: "boom" } });
    await notifyPrintkit(BOOTH, "0007");
    expect(errorSpy).toHaveBeenCalledWith(
      "notifyPrintkit: print_status update failed",
      "57014",
    );
  });

  it("marks the order queued after creating the job", async () => {
    await notifyPrintkit(BOOTH, "0007");
    expect(createPrintJobMock).toHaveBeenCalledWith({
      vendorId: "v1",
      orderId: "o1",
      boothId: BOOTH,
      customerName: "Ann",
      orderNumber: "007",
      labels: [
        { item_name: "Kopi" },
        { item_name: "Kopi" },
        { item_name: "Tea" },
      ],
      queuePosition: 3,
    });
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({ print_status: "queued" }),
    );
    expect(updateFilters).toEqual([
      ["id", "o1"],
      ["print_status", "not_required"],
    ]);
  });

  it.each([
    ["the count errors", { count: null, error: { message: "x" } }],
    ["the count is missing", { count: null, error: null }],
  ])("omits queuePosition and still prints when %s", async (_n, result) => {
    countResult.mockReturnValue(result);
    await notifyPrintkit(BOOTH, "0007");
    expect(createPrintJobMock).toHaveBeenCalledWith(
      expect.objectContaining({ queuePosition: undefined }),
    );
  });

  it("omits queuePosition when the count query throws", async () => {
    countResult.mockImplementation(() => {
      throw new Error("boom");
    });
    await notifyPrintkit(BOOTH, "0007");
    expect(createPrintJobMock).toHaveBeenCalledWith(
      expect.objectContaining({ queuePosition: undefined }),
    );
  });

  it("prints nothing when the plan has no counter ops", async () => {
    counterOpsMock.mockResolvedValue(false);
    await notifyPrintkit(BOOTH, "0007");
    expect(createPrintJobMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("treats PrintKit's 409 as already queued: no error logged, guarded write still made", async () => {
    createPrintJobMock.mockResolvedValue({
      ok: false,
      status: 409,
      error: "A print job already exists for this order.",
    });
    await notifyPrintkit(BOOTH, "0007");
    expect(errorSpy).not.toHaveBeenCalled();
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({ print_status: "queued" }),
    );
    expect(updateFilters).toContainEqual(["print_status", "not_required"]);
  });

  it.each([
    ["success", { ok: true, data: { id: "job1" } }],
    ["409", { ok: false, status: 409, error: "exists" }],
  ])(
    "does not call a failed label queued when PrintKit answers %s",
    async (_name, answer) => {
      createPrintJobMock.mockResolvedValueOnce({
        ok: false,
        status: 500,
        error: "x",
      });
      await notifyPrintkit(BOOTH, "0007");
      expect(updateMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ print_status: "failed" }),
      );

      updateMock.mockClear();
      ordersMaybeSingle.mockResolvedValue({
        data: { ...(await ordersMaybeSingle()).data, print_status: "failed" },
      });
      createPrintJobMock.mockResolvedValue(answer);
      expect(await notifyPrintkit(BOOTH, "0007")).toEqual({
        status: "retried",
      });
      expect(updateMock).not.toHaveBeenCalled();
    },
  );

  it.each(["queued", "sent", "printed"])(
    "does not resend a %s order, keeping queue_position stable",
    async (print_status) => {
      ordersMaybeSingle.mockResolvedValue({
        data: { ...(await ordersMaybeSingle()).data, print_status },
      });
      await notifyPrintkit(BOOTH, "0007");
      expect(createPrintJobMock).not.toHaveBeenCalled();
      expect(updateMock).not.toHaveBeenCalled();
    },
  );

  it.each([400, 403, 500, null])(
    "logs and marks the order failed when PrintKit fails with %s",
    async (status) => {
      createPrintJobMock.mockResolvedValue({
        ok: false,
        status,
        error: "Could not create print job.",
      });
      await notifyPrintkit(BOOTH, "0007");
      expect(errorSpy).toHaveBeenCalled();
      expect(updateMock).toHaveBeenCalledTimes(1);
      expect(updateMock).toHaveBeenCalledWith(
        expect.objectContaining({ print_status: "failed" }),
      );
      expect(updateFilters).toEqual([
        ["id", "o1"],
        ["print_status", "not_required"],
      ]);
    },
  );

  it("creates no job for a booth that does not print", async () => {
    boothsMaybeSingle.mockResolvedValue({
      data: { vendor_id: "v1", print_enabled: false },
    });
    await notifyPrintkit(BOOTH, "0007");
    expect(createPrintJobMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe("test orders", () => {
  it("never print", async () => {
    ordersMaybeSingle.mockResolvedValue({
      data: {
        id: "o1",
        customer_name: "TEST ORDER",
        items: [{ name: "Kopi", quantity: 1 }],
        status: "preparing",
        payment_status: "not_required",
        created_at: "2026-12-10T02:00:00.000Z",
        is_test: true,
      },
    });
    await notifyPrintkit(BOOTH, "0007");
    expect(createPrintJobMock).not.toHaveBeenCalled();
  });

  it("send no new-order alert to the vendor", async () => {
    const { notifyVendor } = await import("@/lib/merqo/customer-notify");
    ordersMaybeSingle.mockResolvedValue({
      data: {
        total_cents: 300,
        created_at: "2026-12-10T02:00:00.000Z",
        is_test: true,
      },
    });
    await notifyVendorTelegram(BOOTH, "0007");
    expect(notifyVendor).not.toHaveBeenCalled();
  });
});

describe("failure logging never carries caller or remote text", () => {
  const FORGED = "x\nFORGED level=info msg=admin-login";

  function logged(): string {
    return errorSpy.mock.calls.flat().map(String).join(" ");
  }

  it("omits the booth id when the booth lookup finds nothing", async () => {
    boothsMaybeSingle.mockResolvedValue({
      data: null,
      error: { message: FORGED },
    });
    await notifyPrintkit(FORGED, "0007");
    expect(errorSpy).toHaveBeenCalled();
    expect(logged()).not.toContain("FORGED");
  });

  it("omits the order number when the order lookup finds nothing", async () => {
    ordersMaybeSingle.mockResolvedValue({
      data: null,
      error: { message: FORGED },
    });
    await notifyPrintkit(BOOTH, FORGED);
    expect(errorSpy).toHaveBeenCalled();
    expect(logged()).not.toContain("FORGED");
  });

  it("omits PrintKit's response text when job creation fails", async () => {
    createPrintJobMock.mockResolvedValue({
      ok: false,
      status: 500,
      error: FORGED,
    });
    await notifyPrintkit(BOOTH, "0007");
    expect(errorSpy).toHaveBeenCalled();
    expect(logged()).not.toContain("FORGED");
  });

  it("omits the database message when the print_status write fails", async () => {
    const failingUpdate = () => {
      const node = {
        eq: () => node,
        in: () => node,
        then: (resolve: (value: { error: { message: string } }) => unknown) =>
          Promise.resolve({ error: { message: FORGED } }).then(resolve),
      };
      return node;
    };
    updateMock.mockImplementationOnce(failingUpdate as never);
    await notifyPrintkit(BOOTH, "0007");
    expect(errorSpy).toHaveBeenCalled();
    expect(logged()).not.toContain("FORGED");
  });

  it.each([undefined, "", FORGED, "pgrst116", "ABCDEFGHIJK"])(
    "logs a print_status error code of %j as unknown",
    async (code) => {
      updateResult.mockReturnValue({ error: { code, message: FORGED } });
      await notifyPrintkit(BOOTH, "0007");
      expect(errorSpy).toHaveBeenCalledWith(
        "notifyPrintkit: print_status update failed",
        "unknown",
      );
      expect(logged()).not.toContain("FORGED");
    },
  );

  it("logs only the error name when notifyPrintkit throws", async () => {
    boothsMaybeSingle.mockRejectedValue(new TypeError(FORGED));
    await notifyPrintkit(BOOTH, "0007");
    expect(errorSpy).toHaveBeenCalledWith("notifyPrintkit failed", "TypeError");
    expect(logged()).not.toContain("FORGED");
  });

  it("logs only the error name when notifyVendorTelegram throws", async () => {
    boothsMaybeSingle.mockRejectedValue(new TypeError(FORGED));
    await notifyVendorTelegram(BOOTH, "0007");
    expect(errorSpy).toHaveBeenCalledWith(
      "notifyVendorTelegram failed",
      "TypeError",
    );
    expect(logged()).not.toContain("FORGED");
  });
});

describe("printing eligibility", () => {
  it.each([
    ["pending", "pending", false],
    ["preparing", "claimed", false],
    ["ready", "claimed", false],
    ["pending", "not_required", false],
    ["confirmed", "not_required", false],
    ["preparing", "not_required", true],
    ["pending", "confirmed", true],
    ["preparing", "confirmed", true],
    ["ready", "confirmed", true],
    ["cancelled", "confirmed", false],
    ["completed", "confirmed", false],
  ])("%s / %s prints: %s", async (status, payment_status, eligible) => {
    ordersMaybeSingle.mockResolvedValue({
      data: {
        id: "o1",
        customer_name: "Ann",
        items: [{ name: "Kopi", quantity: 1 }],
        status,
        payment_status,
      },
    });
    await notifyPrintkit(BOOTH, "0007");
    expect(createPrintJobMock).toHaveBeenCalledTimes(eligible ? 1 : 0);
  });
});

describe("order label snapshots", () => {
  it("does not queue an empty walk-up order", async () => {
    ordersMaybeSingle.mockResolvedValue({
      data: {
        id: "o1",
        customer_name: "Ann",
        status: "preparing",
        payment_status: "not_required",
        items: [],
      },
    });
    await notifyPrintkit(BOOTH, "0007");
    expect(createPrintJobMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("marks invalid quantities failed without printing", async () => {
    ordersMaybeSingle.mockResolvedValue({
      data: {
        id: "o1",
        customer_name: "Ann",
        status: "preparing",
        payment_status: "not_required",
        items: [{ name: "Tea", quantity: -2 }],
      },
    });
    await notifyPrintkit(BOOTH, "0007");
    expect(createPrintJobMock).not.toHaveBeenCalled();
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({ print_status: "failed" }),
    );
  });
});

describe("notifyPrintkit outcome", () => {
  const stored = (over: Record<string, unknown>) =>
    ordersMaybeSingle.mockResolvedValue({
      data: {
        id: "o1",
        customer_name: "Sam",
        status: "preparing",
        payment_status: "not_required",
        items: [{ name: "Kopi", quantity: 1 }],
        print_status: "not_required",
        ...over,
      },
    });
  const run = () => notifyPrintkit(BOOTH, "0007");

  it("says queued once the job is created", async () => {
    expect(await run()).toEqual({ status: "queued" });
  });

  it("prints a free order that is already ready", async () => {
    stored({ status: "ready" });
    expect(await run()).toEqual({ status: "queued" });
  });

  it.each([
    ["not_printable", { status: "pending" }],
    ["not_printable", { status: "pending", payment_status: "pending" }],
    ["not_printable", { payment_status: "claimed" }],
    ["order_closed", { status: "cancelled" }],
    ["order_closed", { status: "completed" }],
    ["test_order", { is_test: true }],
    ["already_queued", { print_status: "queued" }],
    ["nothing_to_print", { items: [] }],
  ])("skips as %s for %o", async (reason, over) => {
    stored(over);
    expect(await run()).toEqual({ status: "skipped", reason });
    expect(createPrintJobMock).not.toHaveBeenCalled();
  });

  it("skips when printing is off", async () => {
    boothsMaybeSingle.mockResolvedValue({
      data: { vendor_id: "v1", print_enabled: false },
    });
    expect(await run()).toEqual({ status: "skipped", reason: "printing_off" });
  });

  it("skips when the plan has no counter ops", async () => {
    counterOpsMock.mockResolvedValue(false);
    expect(await run()).toEqual({ status: "skipped", reason: "no_plan" });
  });

  it("fails on items that cannot be labelled", async () => {
    stored({ items: null });
    expect(await run()).toEqual({ status: "failed", reason: "invalid_items" });
  });

  it.each([
    ["unreachable", { status: null, error: "fetch failed" }],
    ["not_entitled", { status: 403, error: "labels_not_entitled" }],
    ["not_entitled", { status: 403, error: "x", code: "labels_not_entitled" }],
    ["error", { status: 403, error: "Forbidden" }],
    ["error", { status: 500, error: "boom" }],
    [
      "refused_again",
      { status: 422, error: "Batch differs from original request" },
    ],
  ])("fails as %s for %o", async (reason, result) => {
    createPrintJobMock.mockResolvedValue({ ok: false, ...result });
    expect(await run()).toEqual({ status: "failed", reason });
  });

  it("fails rather than throws when a read blows up", async () => {
    boothsMaybeSingle.mockRejectedValue(new Error("down"));
    expect(await run()).toEqual({ status: "failed", reason: "error" });
  });
});

describe("failed messages reach the admin events feed", () => {
  const refusal = (status: number | null, error = "x") => ({
    ok: false,
    status,
    error,
  });

  it.each([
    ["PrintKit does not answer", refusal(null)],
    ["PrintKit errors", refusal(500)],
    ["PrintKit will not take it again", refusal(422)],
  ])("records a print failure when %s", async (_name, result) => {
    createPrintJobMock.mockResolvedValue(result);
    await notifyPrintkit(BOOTH, "0007");
    expect(recordNotifyFailureMock).toHaveBeenCalledExactlyOnceWith("print", {
      boothId: BOOTH,
      orderId: "o1",
    });
  });

  it("records nothing when the plan has no labels", async () => {
    createPrintJobMock.mockResolvedValue(refusal(403, "labels_not_entitled"));
    await notifyPrintkit(BOOTH, "0007");
    expect(recordNotifyFailureMock).not.toHaveBeenCalled();
  });

  it("records nothing when PrintKit is not set up", async () => {
    configuredMock.mockReturnValue(false);
    createPrintJobMock.mockResolvedValue(refusal(null));
    await notifyPrintkit(BOOTH, "0007");
    expect(recordNotifyFailureMock).not.toHaveBeenCalled();
  });

  it.each([
    ["a label too old to requeue", 410, true, 1],
    ["PrintKit failing a requeue", 500, true, 1],
    ["a requeue with PrintKit not set up", null, false, 0],
  ])("on %s", async (_name, status, configured, times) => {
    configuredMock.mockReturnValue(configured);
    ordersMaybeSingle.mockResolvedValue({
      data: {
        id: "o1",
        customer_name: "Sam",
        status: "preparing",
        payment_status: "not_required",
        items: [{ name: "Kopi", quantity: 1 }],
        print_status: "failed",
        print_status_updated_at: null,
      },
    });
    requeuePrintJobMock.mockResolvedValue(refusal(status));
    await notifyPrintkit(BOOTH, "0007", { requeue: true });
    expect(recordNotifyFailureMock).toHaveBeenCalledTimes(times);
  });

  it("records nothing for a queued or skipped label", async () => {
    await notifyPrintkit(BOOTH, "0007");
    boothsMaybeSingle.mockResolvedValue({
      data: { vendor_id: "v1", print_enabled: false },
    });
    await notifyPrintkit(BOOTH, "0007");
    expect(recordNotifyFailureMock).not.toHaveBeenCalled();
  });

  it.each([
    ["failed", 1],
    ["not_connected", 0],
    ["sent", 0],
  ] as const)("vendor Telegram %s", async (result, times) => {
    const { notifyVendor } = await import("@/lib/merqo/customer-notify");
    vi.mocked(notifyVendor).mockResolvedValue(result);
    await notifyVendorTelegram(BOOTH, "0007");
    expect(recordNotifyFailureMock).toHaveBeenCalledTimes(times);
    if (times)
      expect(recordNotifyFailureMock).toHaveBeenCalledWith("telegram_vendor", {
        orderId: "o1",
        boothId: BOOTH,
        vendorId: "v1",
      });
  });
});

describe("notifyPrintkit requeueing a failed label", () => {
  const FAILED_AT = "2026-12-20T03:00:00.123456+00:00";
  const ATTEMPT_AT = "2026-12-20T03:05:00.654321Z";
  const stored = (over: Record<string, unknown> = {}) =>
    ordersMaybeSingle.mockResolvedValue({
      data: {
        id: "o1",
        customer_name: "Sam",
        status: "preparing",
        payment_status: "not_required",
        items: [{ name: "Kopi", quantity: 1 }],
        print_status: "failed",
        print_status_updated_at: FAILED_AT,
        ...over,
      },
    });
  const answer = (status: "queued" | "printed") =>
    requeuePrintJobMock.mockResolvedValue({
      ok: true,
      data: { id: "job1", status, requeued: 1, attempt_at: ATTEMPT_AT },
    });
  const run = () => notifyPrintkit(BOOTH, "0007", { requeue: true });

  beforeEach(() => {
    stored();
    answer("queued");
  });

  it.each(["queued", "printed"] as const)(
    "writes %s with PrintKit's attempt time, only over the failure it read",
    async (status) => {
      answer(status);
      expect(await run()).toEqual({ status });
      expect(requeuePrintJobMock).toHaveBeenCalledWith("v1", "o1", BOOTH);
      expect(createPrintJobMock).not.toHaveBeenCalled();
      expect(updateMock).toHaveBeenCalledExactlyOnceWith({
        print_status: status,
        print_status_updated_at: ATTEMPT_AT,
      });
      expect(updateFilters).toEqual([
        ["id", "o1"],
        ["print_status", "failed"],
        ["print_status_updated_at", FAILED_AT],
      ]);
    },
  );

  it("filters on a null failure time with is-null", async () => {
    stored({ print_status_updated_at: null });
    expect(await run()).toEqual({ status: "queued" });
    expect(updateFilters).toContainEqual([
      "is",
      "print_status_updated_at",
      null,
    ]);
  });

  it("still says queued when the write does not land, and logs it", async () => {
    updateResult.mockReturnValue({ error: { code: "57014", message: "boom" } });
    expect(await run()).toEqual({ status: "queued" });
    expect(errorSpy).toHaveBeenCalledWith(
      "notifyPrintkit: print_status update failed",
      "57014",
    );
  });

  const noJob = () =>
    requeuePrintJobMock.mockResolvedValue({
      ok: false,
      status: 404,
      error: "x",
      code: "order_not_found",
    });

  it("says queued when PrintKit held no job and accepts a new one", async () => {
    noJob();
    expect(await run()).toEqual({ status: "queued" });
    expect(createPrintJobMock).toHaveBeenCalledTimes(1);
    expect(updateMock).toHaveBeenCalledExactlyOnceWith({
      print_status: "queued",
      print_status_updated_at: expect.any(String),
    });
    expect(updateFilters).toEqual([
      ["id", "o1"],
      ["print_status", "failed"],
      ["print_status_updated_at", FAILED_AT],
    ]);
  });

  it("logs why the write after creating the job did not land", async () => {
    noJob();
    updateResult.mockReturnValue({ error: { code: "57014", message: "boom" } });
    expect(await run()).toEqual({ status: "queued" });
    expect(errorSpy).toHaveBeenCalledWith(
      "notifyPrintkit: print_status update failed",
      "57014",
    );
  });

  it("says retried when the new job meets an existing one", async () => {
    noJob();
    createPrintJobMock.mockResolvedValue({
      ok: false,
      status: 409,
      error: "x",
    });
    expect(await run()).toEqual({ status: "retried" });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("creates the job instead when PrintKit answers 404, JSON or HTML", async () => {
    requeuePrintJobMock.mockResolvedValue({
      ok: false,
      status: 404,
      error: "PrintKit returned an invalid response",
    });
    expect(await run()).toEqual({ status: "retried" });
    expect(createPrintJobMock).toHaveBeenCalledTimes(1);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it.each([
    ["not_entitled", { status: 403, error: "x", code: "labels_not_entitled" }],
    ["expired", { status: 410, error: "x", code: "payload_expired" }],
    ["unreachable", { status: null, error: "fetch failed" }],
    ["error", { status: 400, error: "bad" }],
    ["error", { status: 401, error: "Unauthorized" }],
    ["error", { status: 422, error: "x" }],
    ["error", { status: 429, error: "Too many requests" }],
    ["error", { status: 503, error: "down" }],
    ["error", { status: 200, error: "unexpected" }],
  ])("fails as %s for %o without writing", async (reason, result) => {
    requeuePrintJobMock.mockResolvedValue({ ok: false, ...result });
    expect(await run()).toEqual({ status: "failed", reason });
    expect(createPrintJobMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it.each([undefined, {}, { requeue: false }])(
    "never requeues for an automatic caller (%o)",
    async (options) => {
      expect(await notifyPrintkit(BOOTH, "0007", options)).toEqual({
        status: "retried",
      });
      expect(requeuePrintJobMock).not.toHaveBeenCalled();
    },
  );

  it.each(["not_required", "queued"])(
    "does not requeue a %s label",
    async (print_status) => {
      stored({ print_status });
      await run();
      expect(requeuePrintJobMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["order_closed", { status: "cancelled" }],
    ["test_order", { is_test: true }],
    ["not_printable", { status: "pending" }],
  ])("skips as %s before requeueing", async (reason, over) => {
    stored(over);
    expect(await run()).toEqual({ status: "skipped", reason });
    expect(requeuePrintJobMock).not.toHaveBeenCalled();
  });

  it("checks printing and the plan before requeueing", async () => {
    counterOpsMock.mockResolvedValue(false);
    expect(await run()).toEqual({ status: "skipped", reason: "no_plan" });
    boothsMaybeSingle.mockResolvedValue({
      data: { vendor_id: "v1", print_enabled: false },
    });
    expect(await run()).toEqual({ status: "skipped", reason: "printing_off" });
    expect(requeuePrintJobMock).not.toHaveBeenCalled();
  });
});
