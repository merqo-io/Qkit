// @vitest-environment jsdom
// page.tsx is awaited and rendered directly (dashboard/layout.dom.test.tsx's
// approach); nested async/side-effecting children are stubbed so this stays
// focused on TelegramConnect gating and the redirect guard.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { OrderStatus } from "@/lib/types";
import OrderStatusPage from "./page";
import { formatDateTime } from "@merqo/ui";

const { notFoundMock, redirectMock, headersMock, poweredBy } = vi.hoisted(
  () => ({
    poweredBy: vi.fn(),
    // Both throw to abort rendering — mirrors the real next/navigation
    // behavior so a test hitting either branch doesn't fall through into the
    // rest of the function body, same as it never would in production.
    notFoundMock: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
    redirectMock: vi.fn((url: string) => {
      throw new Error(`NEXT_REDIRECT:${url}`);
    }),
    // Real, allowlisted host by default; individual tests override to probe
    // resolveOrigin's host-allowlist behavior.
    headersMock: vi.fn(() =>
      Promise.resolve(new Headers({ host: "booth.merqo.io" })),
    ),
  }),
);

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  redirect: redirectMock,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/headers", () => ({ headers: headersMock }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("./order-status-poller", () => ({
  OrderStatusPoller: ({
    telegramRow,
    telegramConnected,
    pickupSlot,
    awaitingPayment,
    arrivalMethod,
    completedAt,
  }: {
    completedAt?: string | null;
    awaitingPayment: boolean;
    arrivalMethod?: string;
    telegramRow?: React.ReactNode;
    telegramConnected?: boolean;
    pickupSlot?: React.ReactNode;
  }) => (
    <div
      data-testid="poller"
      data-telegram-connected={telegramConnected}
      data-awaiting-payment={awaitingPayment}
      data-arrival-method={arrivalMethod}
      data-completed-at={completedAt ?? ""}
    >
      {telegramRow}
      {pickupSlot}
    </div>
  ),
}));
const { arrivalMethods } = vi.hoisted(() => ({ arrivalMethods: vi.fn() }));
vi.mock("@/lib/arrival-method", () => ({
  readArrivalMethods: arrivalMethods,
}));
vi.mock("@/lib/powered-by", () => ({
  showPoweredByMerqo: poweredBy,
}));
vi.mock("./earn-link", () => ({ EarnLink: () => null }));
const { connectStatusMock } = vi.hoisted(() => ({
  connectStatusMock: vi.fn(),
}));
vi.mock("@/lib/merqo/customer-notify", () => ({
  getCustomerConnectStatus: connectStatusMock,
}));
vi.mock("./telegram-connect", () => ({
  TelegramConnect: () => <div data-testid="telegram-connect" />,
}));
vi.mock("@/lib/merqo/vendor-profile", () => ({
  getOrCreateVendorProfile: vi.fn().mockResolvedValue(null),
}));
// Exposes the exact URL passed to react-qr-code as a DOM attribute, so tests
// can assert what resolveOrigin actually embedded rather than just presence.
vi.mock("react-qr-code", () => ({
  default: ({ value }: { value: string }) => (
    <div data-testid="pickup-qr" data-value={value} />
  ),
}));

const BOOTH_ID = "00000000-0000-4000-8000-000000000001";
const TOKEN = "00000000-0000-4000-8000-000000000002";
const VENDOR_ID = "00000000-0000-4000-8000-000000000003";
const ORDER_NUMBER = "1";

// Fresh by default: an order older than STALE_ORDER_VIEW_HOURS renders the
// "older order" notice instead of the live affordances (see resolveStaleView
// in page.tsx), which is its own describe block below.
function makeOrder(status: OrderStatus, createdAt = new Date().toISOString()) {
  return {
    id: "00000000-0000-4000-8000-000000000004",
    booth_id: BOOTH_ID,
    order_number: ORDER_NUMBER,
    access_token: TOKEN,
    status,
    payment_status: "not_required",
    customer_name: "Alex",
    items: [],
    total_cents: 0,
    created_at: createdAt,
  };
}

const booth = {
  name: "Kopi Corner",
  vendor_id: VENDOR_ID,
  social_links: null,
};

// Minimal valid boardSettingsSchema shape (see @/lib/schemas), required
// fields filled in.
const VALID_BOARD_SETTINGS = {
  aging_min: 5,
  overdue_min: 10,
  sound_id: "chime",
  desktop_notify: false,
  undo_seconds: 4,
  daily_order_number_reset: false,
  show_wait_estimate: true,
  default_prep_minutes: null,
  ready_auto_clear_min: null,
};

const { maybeSingle, boothSingle, vendorMaybeSingle, planMaybeSingle } =
  vi.hoisted(() => ({
    maybeSingle: vi.fn(),
    boothSingle: vi.fn(),
    vendorMaybeSingle: vi.fn(),
    planMaybeSingle: vi.fn(),
  }));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () =>
    Promise.resolve({
      from: (table: string) => {
        if (table === "orders")
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ eq: () => ({ maybeSingle }) }),
              }),
            }),
          };
        if (table === "booths")
          return {
            select: () => ({ eq: () => ({ single: boothSingle }) }),
          };
        if (table === "vendors")
          return {
            select: () => ({ eq: () => ({ maybeSingle: vendorMaybeSingle }) }),
          };
        if (table === "vendor_entitlements")
          return {
            select: () => ({ eq: () => ({ maybeSingle: planMaybeSingle }) }),
          };
        throw new Error(`unexpected table ${table}`);
      },
    }),
}));

beforeEach(() => {
  connectStatusMock.mockReset().mockResolvedValue(false);
  maybeSingle.mockReset();
  boothSingle.mockReset().mockResolvedValue({ data: booth });
  // No board_settings row -> boardSettingsSchema fails -> resolveOrderDisplay
  // degrades to the real order_number, no second query.
  vendorMaybeSingle.mockReset().mockResolvedValue({ data: null });
  planMaybeSingle.mockReset().mockResolvedValue({ data: null });
  poweredBy.mockReset().mockResolvedValue(false);
  notFoundMock.mockClear();
  redirectMock.mockClear();
  headersMock
    .mockReset()
    .mockResolvedValue(new Headers({ host: "booth.merqo.io" }));
});

async function renderPage(status: OrderStatus, createdAt?: string) {
  maybeSingle.mockResolvedValue({
    data: makeOrder(status, createdAt),
    error: null,
  });
  const jsx = await OrderStatusPage({
    params: Promise.resolve({ boothId: BOOTH_ID, orderNumber: ORDER_NUMBER }),
    searchParams: Promise.resolve({ t: TOKEN }),
  });
  return render(jsx);
}

describe("OrderStatusPage — TelegramConnect gating", () => {
  it.each<OrderStatus>(["pending", "confirmed", "preparing"])(
    "renders TelegramConnect while status is %s",
    async (status) => {
      await renderPage(status);
      expect(screen.getByTestId("telegram-connect")).toBeInTheDocument();
    },
  );

  it.each<OrderStatus>(["ready", "completed", "cancelled"])(
    "does not render TelegramConnect once status is %s",
    async (status) => {
      await renderPage(status);
      expect(screen.queryByTestId("telegram-connect")).not.toBeInTheDocument();
    },
  );
});

describe("OrderStatusPage — Telegram state for the alert pill", () => {
  it("tells the poller when Telegram is connected", async () => {
    connectStatusMock.mockResolvedValue(true);
    await renderPage("preparing");
    expect(screen.getByTestId("poller")).toHaveAttribute(
      "data-telegram-connected",
      "true",
    );
  });

  it("reports not connected and drops the row when merqo is down", async () => {
    connectStatusMock.mockResolvedValue(null);
    await renderPage("preparing");
    expect(screen.getByTestId("poller")).toHaveAttribute(
      "data-telegram-connected",
      "false",
    );
    expect(screen.queryByTestId("telegram-connect")).not.toBeInTheDocument();
  });
});

describe("OrderStatusPage — ticket order", () => {
  it("puts the pickup QR inside the poller, in the alert pill's slot", async () => {
    boothSingle.mockResolvedValue({
      data: { ...booth, pickup_scan_enabled: true },
    });
    await renderPage("ready");
    expect(screen.getByTestId("poller")).toContainElement(
      screen.getByTestId("pickup-qr"),
    );
  });

  it("turns the number green when ready and leaves it plain otherwise", async () => {
    const { unmount } = await renderPage("ready");
    expect(screen.getByRole("heading", { level: 1 })).toHaveClass(
      "text-status-ready",
    );
    unmount();
    await renderPage("preparing");
    expect(screen.getByRole("heading", { level: 1 })).not.toHaveClass(
      "text-status-ready",
    );
  });

  it("lists the order, then the booth socials, after the status block", async () => {
    boothSingle.mockResolvedValue({
      data: {
        ...booth,
        social_links: { instagram: "https://instagram.com/kopi" },
      },
    });
    maybeSingle.mockResolvedValue({
      data: {
        ...makeOrder("preparing"),
        items: [{ menuItemId: "m1", name: "Kopi", quantity: 1 }],
      },
      error: null,
    });
    render(
      await OrderStatusPage({
        params: Promise.resolve({
          boothId: BOOTH_ID,
          orderNumber: ORDER_NUMBER,
        }),
        searchParams: Promise.resolve({ t: TOKEN }),
      }),
    );
    const poller = screen.getByTestId("poller");
    const item = screen.getByText(/Kopi$/);
    const follow = screen.getByRole("group", { name: "Follow Kopi Corner" });
    expect(
      poller.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      item.compareDocumentPosition(follow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe("OrderStatusPage — paying in person", () => {
  const NOTE = "Pay at counter";

  async function renderPriced(paymentStatus: string, status: OrderStatus) {
    maybeSingle.mockResolvedValue({
      data: {
        ...makeOrder(status),
        payment_status: paymentStatus,
        total_cents: 350,
      },
      error: null,
    });
    const jsx = await OrderStatusPage({
      params: Promise.resolve({ boothId: BOOTH_ID, orderNumber: ORDER_NUMBER }),
      searchParams: Promise.resolve({ t: TOKEN }),
    });
    return render(jsx);
  }

  it("tells the customer to pay at the counter for a priced order the booth takes no payment for", async () => {
    await renderPriced("not_required", "preparing");
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("says nothing on a free order", async () => {
    await renderPage("preparing");
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it("says nothing once the order is collected", async () => {
    await renderPriced("not_required", "completed");
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it("says nothing when the order was paid through QKit", async () => {
    await renderPriced("confirmed", "preparing");
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });
});

async function renderOrder(
  extra: Record<string, unknown>,
  status: OrderStatus = "preparing",
) {
  maybeSingle.mockResolvedValue({
    data: { ...makeOrder(status), ...extra },
    error: null,
  });
  return render(
    await OrderStatusPage({
      params: Promise.resolve({ boothId: BOOTH_ID, orderNumber: ORDER_NUMBER }),
      searchParams: Promise.resolve({ t: TOKEN }),
    }),
  );
}

const ITEMS = [{ menuItemId: "m1", name: "Kopi", quantity: 1 }];

describe("OrderStatusPage — the one order button", () => {
  it.each<OrderStatus>(["pending", "confirmed", "preparing", "ready"])(
    "is a link to the menu while the order is %s",
    async (status) => {
      await renderOrder({ items: ITEMS }, status);
      expect(screen.getByRole("link", { name: "Order more" })).toHaveAttribute(
        "href",
        `/order/${BOOTH_ID}`,
      );
      expect(
        screen.queryByRole("button", { name: /order/i }),
      ).not.toBeInTheDocument();
    },
  );

  it.each<OrderStatus>(["completed", "cancelled"])(
    "reorders the same items once the order is %s",
    async (status) => {
      await renderOrder({ items: ITEMS }, status);
      expect(
        screen.getByRole("button", { name: "Order this again" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: /order/i }),
      ).not.toBeInTheDocument();
    },
  );

  it("falls back to the menu when there is nothing to reorder", async () => {
    await renderOrder({ items: [] }, "completed");
    expect(
      screen.getByRole("link", { name: "Order this again" }),
    ).toHaveAttribute("href", `/order/${BOOTH_ID}`);
  });
});

describe("OrderStatusPage — payment tag", () => {
  it.each([
    ["confirmed", "Paid"],
    ["claimed", "Checking payment"],
    ["not_required", "Pay at counter"],
  ])("tags a %s payment beside the total", async (payment_status, tag) => {
    await renderOrder({ payment_status, total_cents: 350 });
    expect(screen.getByText(tag)).toBeInTheDocument();
  });

  it("claims nothing about money on a cancelled order", async () => {
    await renderOrder(
      { payment_status: "confirmed", total_cents: 350 },
      "cancelled",
    );
    expect(screen.queryByText("Paid")).not.toBeInTheDocument();
  });
});

describe("OrderStatusPage — ready without pickup scanning", () => {
  it("asks the customer to show their number", async () => {
    await renderOrder({}, "ready");
    expect(
      screen.getByText("Show your number #1 at the counter"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("pickup-qr")).not.toBeInTheDocument();
  });
});

describe("OrderStatusPage — header and times", () => {
  it("says how long ago a live order was placed", async () => {
    await renderPage("preparing");
    expect(await screen.findByText("just now")).toBeInTheDocument();
  });

  it.each<OrderStatus>(["completed", "cancelled"])(
    "leaves the times to the status box once %s",
    async (status) => {
      await renderPage(status);
      expect(screen.queryByText("just now")).not.toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 1 })).toHaveClass(
        "line-through",
      );
    },
  );

  it("hands the collected time to the status box", async () => {
    const completed_at = new Date().toISOString();
    await renderOrder({ completed_at }, "completed");
    expect(screen.getByTestId("poller")).toHaveAttribute(
      "data-completed-at",
      completed_at,
    );
  });
});

describe("OrderStatusPage — card theme", () => {
  const ticket = (container: HTMLElement) =>
    container.querySelector("[data-card-theme]");
  const PAID = {
    tier: "qkit",
    founder: false,
    stats_window: "90d",
    event_pass_starts_at: null,
    event_pass_ends_at: null,
    valid_until: null,
  };

  it("wears the vendor's board theme", async () => {
    vendorMaybeSingle.mockResolvedValue({ data: { card_theme: "receipt" } });
    planMaybeSingle.mockResolvedValue({ data: PAID });
    const { container } = await renderPage("preparing");
    expect(ticket(container)).toHaveAttribute("data-card-theme", "receipt");
  });

  it("is Clean for a free vendor with a stored paid theme", async () => {
    vendorMaybeSingle.mockResolvedValue({ data: { card_theme: "receipt" } });
    const { container } = await renderPage("preparing");
    expect(ticket(container)).toHaveAttribute("data-card-theme", "clean");
  });
});

describe("OrderStatusPage — booth links", () => {
  it("shows the website as an icon beside the socials, named for screen readers", async () => {
    boothSingle.mockResolvedValue({
      data: {
        ...booth,
        social_links: {
          website: "https://kopi.example",
          instagram: "https://instagram.com/kopi",
        },
      },
    });
    await renderPage("preparing");
    const group = screen.getByRole("group", { name: "Follow Kopi Corner" });
    const website = within(group).getByRole("link", { name: /website/i });
    expect(website).toHaveAttribute("href", "https://kopi.example");
    expect(website.querySelector("svg")).not.toBeNull();
    expect(website).toHaveTextContent("");
    expect(within(group).getAllByRole("link")).toHaveLength(2);
  });
});

describe("OrderStatusPage — reopened older order", () => {
  // A repeat customer's browser restores an earlier visit's status URL, which
  // otherwise renders as a live order: a big number the stall is not calling,
  // and a status that will never change (Kessie's AAR, order 65).
  const LAST_MONTH = "2026-08-16T00:00:00Z";

  it("stamps a reopened order as past, with the date it was placed", async () => {
    await renderPage("preparing", LAST_MONTH);
    expect(screen.getByText("Past order")).toBeInTheDocument();
    expect(screen.getByText("This is not today's order")).toBeInTheDocument();
    // The date in full, so staff handed this screen can see it is not
    // today's, and a customer cannot present it as a current order.
    expect(screen.getByText(formatDateTime(LAST_MONTH))).toBeInTheDocument();
  });

  it("strikes the number through, so it cannot pass for a live one", async () => {
    await renderPage("preparing", LAST_MONTH);
    expect(screen.getByRole("heading", { level: 1 })).toHaveClass(
      "line-through",
    );
  });

  it("stamps a reopened collected order as collected, with when", async () => {
    await renderPage("completed", LAST_MONTH);
    expect(screen.getByText("Collected")).toBeInTheDocument();
    expect(screen.getByText(formatDateTime(LAST_MONTH))).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveClass(
      "line-through",
    );
  });

  it("leaves a live order's number plain", async () => {
    await renderPage("preparing");
    expect(screen.getByRole("heading", { level: 1 })).not.toHaveClass(
      "line-through",
    );
    expect(screen.queryByText("Past order")).not.toBeInTheDocument();
  });

  it("hides the Telegram connect offer, which could not reach them anyway", async () => {
    await renderPage("preparing", LAST_MONTH);
    expect(screen.queryByTestId("telegram-connect")).not.toBeInTheDocument();
  });

  it("says nothing about an order placed minutes ago", async () => {
    await renderPage("preparing");
    expect(
      screen.queryByText("This is an older order"),
    ).not.toBeInTheDocument();
  });
});

describe("OrderStatusPage — pending-payment redirect guard", () => {
  it("redirects to /pay when payment_status is still pending", async () => {
    maybeSingle.mockResolvedValue({
      data: { ...makeOrder("pending"), payment_status: "pending" },
      error: null,
    });

    await expect(
      OrderStatusPage({
        params: Promise.resolve({
          boothId: BOOTH_ID,
          orderNumber: ORDER_NUMBER,
        }),
        searchParams: Promise.resolve({ t: TOKEN }),
      }),
    ).rejects.toThrow();

    expect(redirectMock).toHaveBeenCalledWith(
      `/order/${BOOTH_ID}/pay?t=${TOKEN}`,
    );
  });

  it("does not redirect once payment_status is past pending", async () => {
    await renderPage("preparing");
    expect(redirectMock).not.toHaveBeenCalled();
  });
});

describe("OrderStatusPage — pickup QR", () => {
  it("shows a pickup QR when ready and the booth has self-checkout pickup on", async () => {
    boothSingle.mockResolvedValue({
      data: { ...booth, pickup_scan_enabled: true },
    });
    await renderPage("ready");
    expect(
      screen.getByText(/show this at the pickup counter/i),
    ).toBeInTheDocument();
    expect(screen.getByTestId("pickup-qr")).toHaveAttribute(
      "data-value",
      `https://booth.merqo.io/order/${BOOTH_ID}/${ORDER_NUMBER}?t=${TOKEN}`,
    );
  });

  it("shows no pickup QR when the booth has it off", async () => {
    boothSingle.mockResolvedValue({
      data: { ...booth, pickup_scan_enabled: false },
    });
    await renderPage("ready");
    expect(
      screen.queryByText(/show this at the pickup counter/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("pickup-qr")).not.toBeInTheDocument();
  });

  it("keeps the ready slot filled with a counter line when pickup scan is off", async () => {
    boothSingle.mockResolvedValue({
      data: { ...booth, pickup_scan_enabled: false },
    });
    await renderPage("ready");
    expect(
      within(screen.getByTestId("poller")).getByText(
        /show your number .+ at the counter/i,
      ),
    ).toBeInTheDocument();
  });

  it("ignores the retired vendor-wide board_settings key", async () => {
    vendorMaybeSingle.mockResolvedValue({
      data: {
        board_settings: { ...VALID_BOARD_SETTINGS, pickup_scan_enabled: true },
      },
    });
    await renderPage("ready");
    expect(
      screen.queryByText(/show this at the pickup counter/i),
    ).not.toBeInTheDocument();
  });

  it("shows no pickup QR when not ready even if the booth has it on", async () => {
    boothSingle.mockResolvedValue({
      data: { ...booth, pickup_scan_enabled: true },
    });
    await renderPage("preparing");
    expect(
      screen.queryByText(/show this at the pickup counter/i),
    ).not.toBeInTheDocument();
  });
});

describe("OrderStatusPage — pickup QR origin allowlist", () => {
  beforeEach(() => {
    boothSingle.mockResolvedValue({
      data: { ...booth, pickup_scan_enabled: true },
    });
  });

  it("trusts a plain vercel.app host", async () => {
    headersMock.mockResolvedValue(new Headers({ host: "qkit.merqo.io" }));
    await renderPage("ready");
    expect(screen.getByTestId("pickup-qr")).toHaveAttribute(
      "data-value",
      `https://qkit.merqo.io/order/${BOOTH_ID}/${ORDER_NUMBER}?t=${TOKEN}`,
    );
  });

  it("falls back to the placeholder origin for an untrusted host, never embedding it", async () => {
    headersMock.mockResolvedValue(new Headers({ host: "evil.example.com" }));
    await renderPage("ready");
    expect(screen.getByTestId("pickup-qr")).toHaveAttribute(
      "data-value",
      `https://qkit.example/order/${BOOTH_ID}/${ORDER_NUMBER}?t=${TOKEN}`,
    );
  });

  it("ignores a spoofed x-forwarded-host when the real host is untrusted", async () => {
    headersMock.mockResolvedValue(
      new Headers({
        host: "evil.example.com",
        "x-forwarded-host": "also-evil.example.com",
      }),
    );
    await renderPage("ready");
    expect(screen.getByTestId("pickup-qr")).toHaveAttribute(
      "data-value",
      `https://qkit.example/order/${BOOTH_ID}/${ORDER_NUMBER}?t=${TOKEN}`,
    );
  });

  it("falls back to an allowlisted x-forwarded-host when the real host isn't allowlisted", async () => {
    headersMock.mockResolvedValue(
      new Headers({
        host: "internal-lb.local",
        "x-forwarded-host": "booth.merqo.io",
      }),
    );
    await renderPage("ready");
    expect(screen.getByTestId("pickup-qr")).toHaveAttribute(
      "data-value",
      `https://booth.merqo.io/order/${BOOTH_ID}/${ORDER_NUMBER}?t=${TOKEN}`,
    );
  });
});

describe("OrderStatusPage Powered by merqo line", () => {
  it("shows for a Free vendor and is hidden otherwise", async () => {
    poweredBy.mockResolvedValue(true);
    const { unmount } = await renderPage("pending");
    expect(poweredBy).toHaveBeenCalledWith(VENDOR_ID);
    expect(
      screen.getByRole("link", { name: "Powered by merqo" }),
    ).toHaveAttribute("href", "https://merqo.io");
    unmount();
    poweredBy.mockResolvedValue(false);
    await renderPage("pending");
    expect(screen.queryByText("Powered by merqo")).toBeNull();
  });
});

// The poller hides the arrival button on this flag, and the pay panel's
// router.refresh() is what brings a new value to an open page.
describe("OrderStatusPage payment state handed to the poller", () => {
  it.each([
    ["claimed", "true"],
    ["confirmed", "false"],
    ["not_required", "false"],
  ])("a %s payment passes awaitingPayment=%s", async (paymentStatus, flag) => {
    maybeSingle.mockResolvedValue({
      data: { ...makeOrder("pending"), payment_status: paymentStatus },
      error: null,
    });
    const jsx = await OrderStatusPage({
      params: Promise.resolve({ boothId: BOOTH_ID, orderNumber: ORDER_NUMBER }),
      searchParams: Promise.resolve({ t: TOKEN }),
    });
    render(jsx);
    expect(screen.getByTestId("poller")).toHaveAttribute(
      "data-awaiting-payment",
      flag,
    );
  });
});

describe("OrderStatusPage arrival method handed to the poller", () => {
  it.each([
    ["a scan booth", { [BOOTH_ID]: "qr_scan" }, "qr_scan"],
    ["a missing column", {}, null],
    ["a failed read", null, "unknown"],
  ])("passes %s on", async (_name, methods, expected) => {
    arrivalMethods.mockResolvedValue(methods);
    boothSingle.mockResolvedValue({
      data: { ...booth, requires_arrival_confirm: true },
    });
    await renderPage("pending");
    // No attribute is the poller's default, which is tap.
    expect(
      screen.getByTestId("poller").getAttribute("data-arrival-method"),
    ).toBe(expected);
  });
});
