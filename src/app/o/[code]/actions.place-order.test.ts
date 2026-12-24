import { describe, it, expect, vi, beforeEach } from "vitest";

// place_order is reached only after the anti-flood check; stub both RPCs so
// execution flows exactly to the reject/success point under test.
const rpc = vi.fn();

// Service-role lookups for the post-order vendor alert: booths -> vendor_id,
// orders -> total_cents. Each test configures the queues it needs; defaults
// resolve to "not found" so tests that don't care about the alert at all
// (the pre-existing ones above) just no-op through it.
let boothQueue: { data: unknown }[] = [];
let orderQueue: { data: unknown }[] = [];
let vendorQueue: { data: unknown }[] = [];
const orderUpdateMock = vi.fn().mockReturnValue({
  eq: vi.fn().mockReturnValue({
    eq: vi.fn().mockResolvedValue({ error: null }),
  }),
});
const serviceFrom = vi.fn((table: string) => {
  if (table === "booths") {
    return {
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve(boothQueue.shift() ?? { data: null }),
        }),
        in: async (_col: string, ids: string[]) => ({
          data: [{ id: ids[0], cap_reset_at: null }],
          error: null,
        }),
      }),
    };
  }
  if (table === "booth_service_starts") {
    return {
      select: () => ({
        in: () => ({
          gte: async () => ({ data: [], error: null }),
        }),
      }),
    };
  }
  if (table === "vendors") {
    // Defaults to no row -> boardSettingsSchema fails to parse ->
    // notifyVendorTelegram falls back to the raw order_number, matching every
    // existing expectation in this suite. Individual tests can push a real
    // board_settings row to exercise the daily-reset relabeling instead.
    return {
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve(vendorQueue.shift() ?? { data: null }),
        }),
      }),
    };
  }
  if (table === "orders") {
    return {
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve(orderQueue.shift() ?? { data: null }),
          }),
        }),
        in: (_col: string, ids: string[]) => ({
          gte: () => ({
            order: () => ({
              order: () => ({
                range: async () => {
                  const next = orderQueue.shift() as
                    | { data: { order_number: string; created_at: string }[] }
                    | undefined;
                  return {
                    data: (next?.data ?? []).map((r) => ({
                      ...r,
                      booth_id: ids[0],
                    })),
                    error: null,
                  };
                },
              }),
            }),
          }),
        }),
      }),
      update: orderUpdateMock,
    };
  }
  throw new Error(`unexpected table: ${table}`);
});

// The service role runs the function unless a test refuses it (0154 not applied).
const serviceRpc = vi.fn((name: string, args: unknown) => rpc(name, args));

const notifyVendor = vi.fn().mockResolvedValue(undefined);
const createPrintJob = vi
  .fn()
  .mockResolvedValue({ ok: true, data: { id: "job-1" } });

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ rpc }),
  createServiceClient: async () => ({
    from: serviceFrom,
    rpc: (name: string, args: unknown) => serviceRpc(name, args),
  }),
}));
vi.mock("@/lib/merqo/customer-notify", () => ({
  notifyVendor: (...args: unknown[]) => notifyVendor(...args),
}));
vi.mock("@/lib/printkit/client", () => ({
  createPrintJob: (...args: unknown[]) => createPrintJob(...args),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Map<string, string>(),
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
const logEvent = vi.fn();
vi.mock("@/app/actions/events", () => ({
  logEvent: (...args: unknown[]) => logEvent(...args),
}));
const SID = "22222222-2222-4222-8222-222222222222";
vi.mock("@/lib/order-session", () => ({
  orderSessionId: async () => SID,
}));

import { placeOrder, checkDiscountCode } from "./actions";
import { DEFAULT_BOARD_SETTINGS } from "@/lib/types";

beforeEach(() => {
  boothQueue = [];
  orderQueue = [];
  vendorQueue = [];
  serviceFrom.mockClear();
  serviceRpc.mockReset().mockImplementation((name, args) => rpc(name, args));
  logEvent.mockClear();
  notifyVendor.mockClear();
  createPrintJob.mockClear();
  orderUpdateMock.mockClear();
});

const validInput = {
  customerName: "Ada",
  items: [{ menuItemId: "m1", name: "Kopi", price_cents: 200, quantity: 1 }],
};
const IDEM = "11111111-1111-1111-8111-111111111111";

// A successful placement can alert the vendor without creating a print job.
function mockSuccessfulRpc() {
  rpc.mockImplementation((name: string) => {
    if (name === "check_rate_limit") return Promise.resolve({ data: true });
    if (name === "place_order")
      return Promise.resolve({
        data: {
          order_number: "0007",
          booth_id: "booth-1",
          access_token: "tok7",
        },
        error: null,
      });
    throw new Error(`unexpected rpc: ${name}`);
  });
}

describe("placeOrder", () => {
  it("maps an ORDER_EXPIRED raise to the rescan message", async () => {
    rpc.mockImplementation((name: string) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      if (name === "place_order")
        return Promise.resolve({
          data: null,
          error: { message: "ORDER_EXPIRED: unknown code" },
        });
      throw new Error(`unexpected rpc: ${name}`);
    });

    const res = await placeOrder("gone", validInput, IDEM);
    expect(res).toEqual({
      success: false,
      error: "This code expired. Please rescan.",
    });
  });

  it("returns the order number and booth id on success", async () => {
    rpc.mockImplementation((name: string) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      if (name === "place_order")
        return Promise.resolve({
          data: { order_number: "0007", booth_id: "b1", access_token: "tok7" },
          error: null,
        });
      throw new Error(`unexpected rpc: ${name}`);
    });

    const res = await placeOrder("code123", validInput, IDEM);
    expect(res).toEqual({
      success: true,
      orderNumber: "0007",
      boothId: "b1",
      accessToken: "tok7",
    });
  });

  it("rejects at the action flood guard without calling place_order", async () => {
    const seen: string[] = [];
    rpc.mockImplementation((name: string) => {
      seen.push(name);
      if (name === "check_rate_limit") return Promise.resolve({ data: false });
      throw new Error(`unexpected rpc: ${name}`);
    });

    const res = await placeOrder("code123", validInput, IDEM);
    expect(res).toEqual({
      success: false,
      error: "Too many orders too fast. Wait a moment and try again.",
    });
    // place_order must NOT be reached once the limiter denies.
    expect(seen).toEqual(["check_rate_limit"]);
  });

  it("limits per session (8/60s) and per IP (60/60s) with distinct keys", async () => {
    const calls: { key: string; limit: number }[] = [];
    rpc.mockImplementation((name: string, args: Record<string, unknown>) => {
      if (name === "check_rate_limit") {
        if ((args.p_key as string).startsWith("order:"))
          calls.push({
            key: args.p_key as string,
            limit: args.p_limit as number,
          });
        return Promise.resolve({ data: true });
      }
      return Promise.resolve({
        data: { order_number: "1", booth_id: "b1", access_token: "t" },
        error: null,
      });
    });
    await placeOrder("code123", validInput, IDEM);
    expect(calls).toEqual([
      {
        key: `order:code123:unknown:${SID}`,
        limit: 8,
      },
      { key: "order:code123:unknown", limit: 60 },
    ]);
  });

  it("refuses when only the session bucket is exhausted", async () => {
    rpc.mockImplementation((name: string, args: Record<string, unknown>) => {
      if (name === "check_rate_limit")
        return Promise.resolve({
          data: args.p_key !== `order:code123:unknown:${SID}`,
        });
      throw new Error(`unexpected rpc: ${name}`);
    });
    const res = await placeOrder("code123", validInput, IDEM);
    expect(res.success).toBe(false);
  });

  it("does not consume the IP bucket when the session is refused", async () => {
    const keys: string[] = [];
    rpc.mockImplementation((name: string, args: Record<string, unknown>) => {
      if (name === "check_rate_limit") {
        keys.push(args.p_key as string);
        return Promise.resolve({ data: false });
      }
      throw new Error(`unexpected rpc: ${name}`);
    });
    await placeOrder("code123", validInput, IDEM);
    expect(keys.filter((k) => k.startsWith("order:"))).toEqual([
      `order:code123:unknown:${SID}`,
    ]);
  });

  it("refuses when the outer IP bucket is exhausted", async () => {
    rpc.mockImplementation((name: string, args: Record<string, unknown>) => {
      if (name === "check_rate_limit")
        return Promise.resolve({ data: args.p_limit !== 60 });
      throw new Error(`unexpected rpc: ${name}`);
    });
    const res = await placeOrder("code123", validInput, IDEM);
    expect(res.success).toBe(false);
  });

  it("fails closed when the limiter errors and never reaches place_order", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const seen: string[] = [];
    rpc.mockImplementation((name: string) => {
      seen.push(name);
      if (name === "check_rate_limit")
        return Promise.resolve({ data: null, error: { message: "boom" } });
      throw new Error(`unexpected rpc: ${name}`);
    });

    const res = await placeOrder("code123", validInput, IDEM);
    expect(res).toEqual({
      success: false,
      error: "Too many orders too fast. Wait a moment and try again.",
    });
    expect(seen).toEqual(["check_rate_limit"]);
  });

  it("fails closed when the limiter call throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const seen: string[] = [];
    rpc.mockImplementation((name: string) => {
      seen.push(name);
      return Promise.reject(new Error("down"));
    });

    const res = await placeOrder("code123", validInput, IDEM);
    expect(res.success).toBe(false);
    expect(seen).not.toContain("place_order");
  });

  it.each([
    [
      "ORDER_UNSERVABLE: booth not serving",
      "This booth isn't taking orders right now.",
    ],
    [
      "ORDER_SOLD_OUT: m1",
      "Sorry, an item just sold out. Please adjust your order.",
    ],
    [
      "ORDER_ITEM_UNAVAILABLE: m1",
      "Sorry, an item just sold out. Please adjust your order.",
    ],
    [
      "ORDER_RATE_LIMITED: booth flood",
      "Too many orders too fast. Wait a moment and try again.",
    ],
    [
      "ORDER_BUSY: too many unpaid orders",
      "This booth has a lot of orders waiting for payment. Try again in a minute.",
    ],
    [
      "ORDER_INVALID: too many items",
      "Could not place order. Please try again.",
    ],
  ])("maps the raise %s to its customer message", async (raise, message) => {
    rpc.mockImplementation((name: string) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      if (name === "place_order")
        return Promise.resolve({ data: null, error: { message: raise } });
      throw new Error(`unexpected rpc: ${name}`);
    });

    const res = await placeOrder("code123", validInput, IDEM);
    expect(res).toEqual({ success: false, error: message });
  });

  it("returns a generic error when place_order output is malformed", async () => {
    rpc.mockImplementation((name: string) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      if (name === "place_order")
        // Missing booth_id — the output schema parse fails.
        return Promise.resolve({ data: { order_number: "0007" }, error: null });
      throw new Error(`unexpected rpc: ${name}`);
    });

    const res = await placeOrder("code123", validInput, IDEM);
    expect(res).toEqual({
      success: false,
      error: "Could not place order. Please try again.",
    });
  });

  it("rejects a malformed idempotency key before any RPC", async () => {
    const spy = vi.fn();
    rpc.mockImplementation(spy);
    const res = await placeOrder("code123", validInput, "not-a-uuid");
    expect(res).toEqual({ success: false, error: "Invalid request" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("passes a supplied customer phone through to place_order", async () => {
    let placeOrderArgs: Record<string, unknown> | undefined;
    rpc.mockImplementation((name: string, args?: Record<string, unknown>) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      if (name === "place_order") {
        placeOrderArgs = args;
        return Promise.resolve({
          data: { order_number: "0007", booth_id: "b1", access_token: "tok7" },
          error: null,
        });
      }
      throw new Error(`unexpected rpc: ${name}`);
    });

    await placeOrder(
      "code123",
      { ...validInput, customerPhone: "+6591234567" },
      IDEM,
    );
    expect(placeOrderArgs).toMatchObject({ p_customer_phone: "+6591234567" });
  });

  it.each([[undefined], [""], ["   "]])(
    "sends an undefined p_customer_phone when omitted or blank (%j)",
    async (customerPhone) => {
      let placeOrderArgs: Record<string, unknown> | undefined;
      rpc.mockImplementation((name: string, args?: Record<string, unknown>) => {
        if (name === "check_rate_limit") return Promise.resolve({ data: true });
        if (name === "place_order") {
          placeOrderArgs = args;
          return Promise.resolve({
            data: {
              order_number: "0007",
              booth_id: "b1",
              access_token: "tok7",
            },
            error: null,
          });
        }
        throw new Error(`unexpected rpc: ${name}`);
      });

      await placeOrder("code123", { ...validInput, customerPhone }, IDEM);
      expect(placeOrderArgs?.p_customer_phone).toBeUndefined();
    },
  );

  describe("vendor alert (redundant channel — must never affect the result)", () => {
    it("calls notifyVendor with the booth's vendor_id and a message containing the order number/total", async () => {
      mockSuccessfulRpc();
      boothQueue = [{ data: { vendor_id: "vendor-1" } }];
      orderQueue = [{ data: { total_cents: 700 } }];

      const res = await placeOrder("code123", validInput, IDEM);

      expect(res).toEqual({
        success: true,
        orderNumber: "0007",
        boothId: "booth-1",
        accessToken: "tok7",
      });
      expect(notifyVendor).toHaveBeenCalledTimes(1);
      const [vendorId, message] = notifyVendor.mock.calls[0];
      expect(vendorId).toBe("vendor-1");
      expect(message).toBe("New order #0007 · S$7.00");
    });

    it("names the order by the day's ticket number when daily reset is on", async () => {
      mockSuccessfulRpc(); // order_number "0007"
      boothQueue = [{ data: { vendor_id: "vendor-1" } }];
      vendorQueue = [
        {
          data: {
            board_settings: {
              ...DEFAULT_BOARD_SETTINGS,
              daily_order_number_reset: true,
            },
          },
        },
      ];
      orderQueue = [
        { data: { total_cents: 700, created_at: new Date().toISOString() } },
        // today's first order (baseline)
        {
          data: [
            { order_number: "0005", created_at: new Date().toISOString() },
          ],
        },
      ];

      const res = await placeOrder("code123", validInput, IDEM);

      // The permanent number still goes back to the caller: it is what the
      // customer's status URL is built from.
      expect(res).toMatchObject({ success: true, orderNumber: "0007" });
      expect(notifyVendor).toHaveBeenCalledWith(
        "vendor-1",
        "New order #003 · S$7.00",
      );
    });

    it("keeps the permanent number when daily reset is off", async () => {
      mockSuccessfulRpc();
      boothQueue = [{ data: { vendor_id: "vendor-1" } }];
      vendorQueue = [
        {
          data: {
            board_settings: {
              ...DEFAULT_BOARD_SETTINGS,
              daily_order_number_reset: false,
            },
          },
        },
      ];
      orderQueue = [{ data: { total_cents: 700 } }];

      await placeOrder("code123", validInput, IDEM);

      expect(notifyVendor).toHaveBeenCalledWith(
        "vendor-1",
        "New order #0007 · S$7.00",
      );
    });

    it("skips silently when the booth can't be resolved", async () => {
      mockSuccessfulRpc();
      boothQueue = [{ data: null }];

      const res = await placeOrder("code123", validInput, IDEM);

      expect(res.success).toBe(true);
      expect(notifyVendor).not.toHaveBeenCalled();
    });

    it("a notifyVendor failure doesn't change placeOrder's own result", async () => {
      mockSuccessfulRpc();
      boothQueue = [{ data: { vendor_id: "vendor-1" } }];
      orderQueue = [{ data: { total_cents: 700 } }];
      notifyVendor.mockRejectedValueOnce(new Error("network down"));

      const res = await placeOrder("code123", validInput, IDEM);

      expect(res).toEqual({
        success: true,
        orderNumber: "0007",
        boothId: "booth-1",
        accessToken: "tok7",
      });
    });
  });

  describe("nullable order_number (payment-required orders)", () => {
    it("does not notify the vendor or print a ticket when the order has no number yet (payment required)", async () => {
      rpc.mockImplementation((name: string) => {
        if (name === "check_rate_limit") return Promise.resolve({ data: true });
        if (name === "place_order")
          return Promise.resolve({
            data: {
              order_number: null,
              booth_id: "booth-1",
              access_token: "tok-1",
            },
            error: null,
          });
        throw new Error(`unexpected rpc: ${name}`);
      });

      const result = await placeOrder("SHORTCODE", validInput, IDEM);

      expect(result).toEqual({
        success: true,
        orderNumber: null,
        boothId: "booth-1",
        accessToken: "tok-1",
      });
      expect(notifyVendor).not.toHaveBeenCalled();
      expect(createPrintJob).not.toHaveBeenCalled();
    });
  });

  it("does not print when a customer places an order", async () => {
    mockSuccessfulRpc();
    boothQueue = [{ data: { vendor_id: "vendor-1", print_enabled: true } }];
    orderQueue = [{ data: { total_cents: 700 } }];
    expect((await placeOrder("code123", validInput, IDEM)).success).toBe(true);
    expect(createPrintJob).not.toHaveBeenCalled();
    expect(orderUpdateMock).not.toHaveBeenCalled();
  });
});

describe("placeOrder basket hold", () => {
  const BOOTH = "22222222-2222-4222-8222-222222222222";

  function mockRpc(release: () => Promise<unknown>) {
    rpc.mockImplementation((name: string) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      if (name === "place_order")
        return Promise.resolve({
          data: { order_number: "0007", booth_id: BOOTH, access_token: "tok7" },
          error: null,
        });
      if (name === "hold_cart") return release();
      throw new Error(`unexpected rpc: ${name}`);
    });
  }

  it("releases this browser's hold once the order lands", async () => {
    mockRpc(() => Promise.resolve({ data: null, error: null }));
    const res = await placeOrder("code123", validInput, IDEM);

    expect(res.success).toBe(true);
    expect(rpc).toHaveBeenCalledWith("hold_cart", {
      p_booth_id: BOOTH,
      p_session: SID,
      p_items: [],
    });
  });

  it("still places the order when releasing the hold throws", async () => {
    mockRpc(() => Promise.reject(new Error("network")));
    const res = await placeOrder("code123", validInput, IDEM);
    expect(res.success).toBe(true);
  });

  it("explains an order over the booth's per-order limit", async () => {
    rpc.mockImplementation((name: string) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      return Promise.resolve({
        data: null,
        error: { message: "ORDER_TOO_LARGE: order asks for 9 items" },
      });
    });
    const res = await placeOrder("code123", validInput, IDEM);
    expect(res).toEqual({
      success: false,
      error:
        "That is more than this booth takes in one order. Remove a few items and try again.",
    });
  });
});

describe("minimum order quantity", () => {
  it("explains an order below an item's minimum", async () => {
    rpc.mockImplementation((name: string) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      return Promise.resolve({
        data: null,
        error: { message: "ORDER_BELOW_MIN: item m1 needs at least 2" },
      });
    });
    const res = await placeOrder("code123", validInput, IDEM);
    expect(res).toEqual({
      success: false,
      error:
        "An item in your order is below its minimum quantity. Adjust your order and try again.",
    });
  });
});

describe("discount codes", () => {
  it("forwards a normalised discount code to place_order", async () => {
    let args: Record<string, unknown> | undefined;
    rpc.mockImplementation((name: string, a: Record<string, unknown>) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      if (name === "place_order") args = a;
      return Promise.resolve({
        data: { order_number: "0007", booth_id: "b1", access_token: "tok7" },
        error: null,
      });
    });
    await placeOrder(
      "code123",
      { ...validInput, discountCode: " test10 " },
      IDEM,
    );
    expect(args?.p_discount_code).toBe("TEST10");
  });

  it("maps a used-up raise to a customer message", async () => {
    rpc.mockImplementation((name: string) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      return Promise.resolve({
        data: null,
        error: { message: "DISCOUNT_USED_UP" },
      });
    });
    const res = await placeOrder(
      "code123",
      { ...validInput, discountCode: "TEST10" },
      IDEM,
    );
    expect(res).toEqual({
      success: false,
      error: "This code has been used up",
    });
  });

  it("previews a code through preview_discount", async () => {
    rpc.mockImplementation((name: string) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      return Promise.resolve({
        data: { code: "TEST10", discount_cents: 40 },
        error: null,
      });
    });
    expect(await checkDiscountCode("code123", "test10", 400)).toEqual({
      success: true,
      code: "TEST10",
      discountCents: 40,
      label: null,
    });
  });

  it("sends the cart lines so a free item code can find its item", async () => {
    rpc.mockImplementation((name: string) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      return Promise.resolve({
        data: { code: "FREELATTE", discount_cents: 550, label: "Free: Latte" },
        error: null,
      });
    });
    const res = await checkDiscountCode("code123", "freelatte", 1100, [
      {
        menuItemId: "latte",
        quantity: 2,
        options: [{ group: "Size", choice: "Large" }],
      },
    ]);
    expect(res).toEqual({
      success: true,
      code: "FREELATTE",
      discountCents: 550,
      label: "Free: Latte",
    });
    expect(rpc).toHaveBeenCalledWith(
      "preview_discount",
      expect.objectContaining({
        p_code: "FREELATTE",
        p_lines: [
          {
            menuItemId: "latte",
            quantity: 2,
            options: [{ group: "Size", choice: "Large" }],
          },
        ],
      }),
    );
  });

  it("rejects malformed cart lines before calling the database", async () => {
    rpc.mockClear();
    const res = await checkDiscountCode("code123", "FREELATTE", 1100, [
      { menuItemId: "latte", quantity: 0 },
    ]);
    expect(res).toEqual({ success: false, error: "Code not valid" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("reports an invalid code from the preview", async () => {
    rpc.mockImplementation((name: string) => {
      if (name === "check_rate_limit") return Promise.resolve({ data: true });
      return Promise.resolve({
        data: null,
        error: { message: "DISCOUNT_INVALID" },
      });
    });
    expect(await checkDiscountCode("code123", "NOPE", 400)).toEqual({
      success: false,
      error: "Code not valid",
    });
  });
});

describe("placeOrder through the server only", () => {
  const placed = { order_number: "0007", booth_id: "b1", access_token: "tok7" };
  const denied = { data: null, error: { code: "42501", message: "denied" } };

  // The visitor's client and the service client share `rpc`, so record which
  // one place_order went through.
  function mockPlaced(data: object = placed) {
    rpc
      .mockReset()
      .mockImplementation((name: string) =>
        Promise.resolve(
          name === "check_rate_limit" ? { data: true } : { data, error: null },
        ),
      );
  }
  const named = (mock: typeof rpc, fn: string) =>
    mock.mock.calls.filter(([name]) => name === fn);

  it("places the order on the service client alone", async () => {
    mockPlaced();
    serviceRpc.mockImplementation((name, args) =>
      name === "check_rate_limit"
        ? rpc(name, args)
        : Promise.resolve({ data: placed, error: null }),
    );
    expect((await placeOrder("code123", validInput, IDEM)).success).toBe(true);
    expect(named(serviceRpc, "place_order")).toHaveLength(1);
    expect(named(rpc, "place_order")).toHaveLength(0);
  });

  it("repeats it as the visitor when the service role is refused", async () => {
    mockPlaced();
    serviceRpc.mockImplementation((name, args) =>
      name === "check_rate_limit" ? rpc(name, args) : Promise.resolve(denied),
    );
    expect((await placeOrder("code123", validInput, IDEM)).success).toBe(true);
    expect(named(rpc, "place_order")).toHaveLength(1);
    expect(named(rpc, "hold_cart")).toHaveLength(1);
  });

  it("sends only known keys with a numeric quantity", async () => {
    mockPlaced();
    const extra = {
      ...validInput,
      items: [{ ...validInput.items[0], cost_cents: 1, note: "x" }],
    };
    await placeOrder("code123", extra, IDEM);
    expect(rpc).toHaveBeenCalledWith(
      "place_order",
      expect.objectContaining({ p_items: validInput.items }),
    );
  });

  it.each([
    ["absent before 0154", placed],
    ["false", { ...placed, replayed: false }],
  ])("alerts and counts a new order (replayed %s)", async (_label, data) => {
    mockPlaced(data);
    boothQueue.push({ data: { vendor_id: "v1" } });
    orderQueue.push({ data: { total_cents: 200 } });
    await placeOrder("code123", validInput, IDEM);
    expect(logEvent).toHaveBeenCalledWith("order_placed", { boothId: "b1" });
    expect(notifyVendor).toHaveBeenCalledTimes(1);
  });

  it("neither alerts nor counts a replayed order, and still releases the hold", async () => {
    mockPlaced({ ...placed, replayed: true });
    boothQueue.push({ data: { vendor_id: "v1" } });
    const res = await placeOrder("code123", validInput, IDEM);
    expect(res).toEqual({
      success: true,
      orderNumber: "0007",
      boothId: "b1",
      accessToken: "tok7",
    });
    expect(logEvent).not.toHaveBeenCalled();
    expect(notifyVendor).not.toHaveBeenCalled();
    expect(named(rpc, "hold_cart")).toHaveLength(1);
  });
});

describe("discount code limits", () => {
  const SESSION_KEY = `discount-try:code123:unknown:${SID}`;
  const IP_KEY = "discount-try:code123:unknown";
  const locked = { success: false, error: "Code not valid" };
  const withCode = { ...validInput, discountCode: "TEST10" };

  // Refuses the named buckets and records every limiter hit and other call.
  function mockLimits(refused: string[] = []) {
    const hits: [string, number, number][] = [];
    const calls: string[] = [];
    rpc.mockReset().mockImplementation((name: string, a: never) => {
      if (name === "check_rate_limit") {
        const { p_key, p_limit, p_window_seconds } = a as {
          p_key: string;
          p_limit: number;
          p_window_seconds: number;
        };
        if (p_key.startsWith("discount"))
          hits.push([p_key, p_limit, p_window_seconds]);
        return Promise.resolve({ data: !refused.includes(p_key) });
      }
      calls.push(name);
      return Promise.resolve({
        data:
          name === "preview_discount"
            ? { code: "TEST10", discount_cents: 40 }
            : { order_number: "1", booth_id: "b1", access_token: "t" },
        error: null,
      });
    });
    return { hits, calls };
  }

  it("counts both actions against the same session and address buckets", async () => {
    const { hits } = mockLimits();
    await checkDiscountCode("code123", "TEST10", 400);
    await placeOrder("code123", withCode, IDEM);
    const pair = [
      [SESSION_KEY, 10, 600],
      [IP_KEY, 60, 600],
    ];
    expect(hits).toEqual([...pair, ...pair]);
  });

  it.each([SESSION_KEY, IP_KEY])(
    "answers a locked caller like a wrong code (%s)",
    async (bucket) => {
      const { calls } = mockLimits([bucket]);
      expect(await checkDiscountCode("code123", "TEST10", 400)).toEqual(locked);
      expect(await placeOrder("code123", withCode, IDEM)).toEqual(locked);
      expect(calls).toEqual([]);
    },
  );

  it("does not spend the address budget once the session is locked", async () => {
    const { hits } = mockLimits([SESSION_KEY]);
    await checkDiscountCode("code123", "TEST10", 400);
    expect(hits.map(([key]) => key)).toEqual([SESSION_KEY]);
  });

  it("still places an order without a code, counting nothing", async () => {
    const { hits, calls } = mockLimits([SESSION_KEY, IP_KEY]);
    expect((await placeOrder("code123", validInput, IDEM)).success).toBe(true);
    expect(calls).toContain("place_order");
    expect(hits).toEqual([]);
  });
});
