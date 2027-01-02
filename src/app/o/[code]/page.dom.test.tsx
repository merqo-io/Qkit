// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
const { rpc, form, expired, recent, poweredBy, capsApply, waitLabel, sales } =
  vi.hoisted(() => ({
    waitLabel: vi.fn(),
    sales: vi.fn(),
    capsApply: vi.fn(),
    poweredBy: vi.fn(),
    rpc: vi.fn(),
    form: vi.fn(),
    expired: vi.fn(),
    recent: vi.fn(),
  }));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ rpc }),
  createServiceClient: async () => ({ rpc }),
}));
vi.mock("@/lib/booth-caps", () => ({ boothCapsApply: capsApply }));
vi.mock("@/lib/wait-estimate", () => ({ loadMenuWaitLabel: waitLabel }));
vi.mock("@/lib/popular-sales", () => ({ loadPopularSales: sales }));
vi.mock("@/lib/powered-by", () => ({
  showPoweredByMerqoForBooth: poweredBy,
}));
vi.mock("@/components/order/order-form", () => ({
  OrderForm: (props: unknown) => {
    form(props);
    return null;
  },
}));
vi.mock("@/components/order/recent-orders", () => ({
  RecentOrders: (props: unknown) => {
    recent(props);
    return null;
  },
}));
vi.mock("@/components/order/expired-code", () => ({
  ExpiredCode: (props: unknown) => {
    expired(props);
    return <p>Unavailable QR</p>;
  },
}));
vi.mock("@/components/widgets/media-image", () => ({
  MediaImage: () => <span>Booth image</span>,
}));
import OrderEntryPage, { generateMetadata } from "./page";
const entry = () =>
  OrderEntryPage({ params: Promise.resolve({ code: "qr-code" }) });
const booth = {
  booth_id: "a",
  name: "Coffee",
  image_url: null,
  hours: null,
  is_active: true,
  servable: true,
  menu_items: [],
  menu_categories: [],
  remaining: {},
  social_links: {},
};
beforeEach(() => {
  vi.clearAllMocks();
  poweredBy.mockResolvedValue(false);
  capsApply.mockResolvedValue(true);
  waitLabel.mockResolvedValue(null);
  sales.mockResolvedValue(null);
  rpc
    .mockReset()
    .mockResolvedValueOnce({ data: booth, error: null })
    .mockResolvedValue({ data: null, error: null });
});
describe("public QR entry", () => {
  it("keeps the menu available when the optional availability request rejects", async () => {
    rpc
      .mockReset()
      .mockResolvedValueOnce({ data: booth, error: null })
      .mockRejectedValueOnce(new Error("Offline"));
    render(await entry());
    expect(form).toHaveBeenCalledWith(
      expect.objectContaining({ closed: false }),
    );
    expect(expired).not.toHaveBeenCalled();
  });
  it("uses the sanitized ordering RPC and scopes recent orders to the booth", async () => {
    render(await entry());
    expect(rpc).toHaveBeenNthCalledWith(1, "get_booth_for_order", {
      p_short_code: "qr-code",
    });
    expect(rpc).toHaveBeenNthCalledWith(2, "booth_availability", {
      p_booth_id: "a",
      p_session: null,
    });
    expect(recent).toHaveBeenCalledWith({ boothId: "a" });
    expect(form).toHaveBeenCalledWith(
      expect.objectContaining({ code: "qr-code", boothId: "a", closed: false }),
    );
    expect(screen.getByRole("heading", { name: "Coffee" })).toBeInTheDocument();
  });
  it("distinguishes a transient RPC error from an expired code", async () => {
    rpc
      .mockReset()
      .mockResolvedValue({ data: null, error: { message: "Unavailable" } });
    render(await entry());
    expect(expired).toHaveBeenCalledWith({ variant: "error" });
    expect(form).not.toHaveBeenCalled();
  });
  it.each([null, {}, { ...booth, name: 12 }])(
    "blocks invalid RPC projections %j",
    async (data) => {
      rpc.mockReset().mockResolvedValue({ data, error: null });
      render(await entry());
      expect(expired).toHaveBeenCalledWith({});
      expect(form).not.toHaveBeenCalled();
      expect(rpc).toHaveBeenCalledTimes(1);
    },
  );
  it.each([1, 10, 11, null, "invalid"])(
    "passes validated raw basket limits to the order form: %s",
    async (data) => {
      const availability =
        data === "invalid"
          ? data
          : {
              remaining: {},
              held: {},
              left: data,
              left_held: 0,
              max_per_order: 4,
            };
      rpc
        .mockReset()
        .mockResolvedValueOnce({ data: booth, error: null })
        .mockResolvedValue({ data: availability, error: null });
      render(await entry());
      expect(form).toHaveBeenCalledWith(
        expect.objectContaining({
          left: data === "invalid" ? null : data,
          maxPerOrder: data === "invalid" ? null : 4,
          closed: false,
        }),
      );
      expect(screen.queryByText(/Only .* left/)).not.toBeInTheDocument();
    },
  );
  // The service client and the visitor's share `rpc` here: the second call is
  // the refused service-role read, the third the visitor's repeat of it.
  it("reads basket limits as the visitor when the service role is refused", async () => {
    rpc
      .mockReset()
      .mockResolvedValueOnce({ data: booth, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "42501" } })
      .mockResolvedValue({
        data: {
          remaining: {},
          held: {},
          left: 3,
          left_held: 0,
          max_per_order: 4,
        },
        error: null,
      });
    render(await entry());
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(form).toHaveBeenCalledWith(
      expect.objectContaining({ left: 3, maxPerOrder: 4 }),
    );
  });
  it("does not block browsing when decorative stock lookup fails", async () => {
    rpc
      .mockReset()
      .mockResolvedValueOnce({ data: booth, error: null })
      .mockResolvedValue({ data: null, error: { message: "Unavailable" } });
    render(await entry());
    expect(form).toHaveBeenCalledWith(
      expect.objectContaining({ closed: false }),
    );
  });
  it.each([
    [{ ...booth, is_active: false }, null, "Closed right now"],
    [{ ...booth, servable: false }, null, "Not taking orders"],
    [{ ...booth, servable: false }, 0, "Sold out"],
  ])(
    "prioritizes the precise closure reason",
    async (data, itemsLeft, title) => {
      rpc
        .mockReset()
        .mockResolvedValueOnce({ data, error: null })
        .mockResolvedValue({
          data: {
            remaining: {},
            held: {},
            left: itemsLeft,
            left_held: 0,
            max_per_order: null,
          },
          error: null,
        });
      render(await entry());
      expect(screen.getByText(title)).toBeInTheDocument();
      expect(screen.queryByText(/today|tomorrow/)).not.toBeInTheDocument();
      expect(form).toHaveBeenCalledWith(
        expect.objectContaining({ closed: true }),
      );
    },
  );
  it("tells the customer a non-servable booth is not taking orders, without naming the plan", async () => {
    rpc
      .mockReset()
      .mockResolvedValueOnce({
        data: { ...booth, servable: false },
        error: null,
      })
      .mockResolvedValue({
        data: {
          remaining: {},
          held: {},
          left: null,
          left_held: 0,
          max_per_order: null,
        },
        error: null,
      });
    render(await entry());
    expect(screen.getByText("Not taking orders")).toBeInTheDocument();
    expect(
      screen.getByText("This booth isn't taking orders right now."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/plan/i)).not.toBeInTheDocument();
  });
  it("restores stock held by other baskets before deciding the booth is sold out", async () => {
    rpc
      .mockReset()
      .mockResolvedValueOnce({ data: booth, error: null })
      .mockResolvedValue({
        data: {
          remaining: {},
          held: {},
          left: 0,
          left_held: 3,
          max_per_order: 4,
        },
        error: null,
      });
    render(await entry());
    expect(form).toHaveBeenCalledWith(
      expect.objectContaining({ left: 3, maxPerOrder: 4, closed: false }),
    );
    expect(screen.queryByText("Sold out")).not.toBeInTheDocument();
  });
  it("treats null hours and no stock as open for a vendor whose caps do not apply", async () => {
    capsApply.mockResolvedValue(false);
    rpc
      .mockReset()
      .mockResolvedValueOnce({ data: booth, error: null })
      .mockResolvedValue({
        data: {
          remaining: {},
          held: {},
          left: 0,
          left_held: 0,
          max_per_order: null,
        },
        error: null,
      });
    render(await entry());
    expect(form).toHaveBeenCalledWith(
      expect.objectContaining({ closed: false, left: null }),
    );
    expect(screen.queryByText("Sold out")).not.toBeInTheDocument();
    expect(screen.queryByText("Closed right now")).not.toBeInTheDocument();
  });
  it("ignores stored hours and stock the RPC still returns when caps do not apply", async () => {
    capsApply.mockResolvedValue(false);
    rpc
      .mockReset()
      .mockResolvedValueOnce({
        data: {
          ...booth,
          hours: { mode: "daily", open: "00:00", close: "00:01" },
          remaining: { "item-1": 0 },
        },
        error: null,
      })
      .mockResolvedValue({
        data: {
          remaining: { "item-1": 0 },
          held: {},
          left: 0,
          left_held: 0,
          max_per_order: null,
        },
        error: null,
      });
    render(await entry());
    expect(form).toHaveBeenCalledWith(
      expect.objectContaining({ closed: false, remaining: {} }),
    );
    expect(screen.queryByText("Closed right now")).not.toBeInTheDocument();
  });
  it("shows the vendor's image and contact links when paused", async () => {
    rpc
      .mockReset()
      .mockResolvedValueOnce({
        data: {
          ...booth,
          is_active: false,
          image_url: "https://images.example/booth.jpg",
          social_links: { website: "https://coffee.example" },
        },
        error: null,
      })
      .mockResolvedValue({ data: null, error: null });
    render(await entry());
    expect(screen.getByText("Booth image")).toBeInTheDocument();
    expect(screen.getByText("Reach Coffee here")).toBeInTheDocument();
  });
});

describe("Powered by merqo line", () => {
  it("shows for a Free booth and links to merqo.io", async () => {
    poweredBy.mockResolvedValue(true);
    render(await entry());
    expect(poweredBy).toHaveBeenCalledWith("a");
    expect(
      screen.getByRole("link", { name: "Powered by merqo" }),
    ).toHaveAttribute("href", "https://merqo.io");
  });

  it("is hidden otherwise", async () => {
    render(await entry());
    expect(screen.queryByText("Powered by merqo")).toBeNull();
  });
});
describe("order page title", () => {
  const images = [{ url: "https://qkit.merqo.io/opengraph-image.png" }];
  const parent = Promise.resolve({
    openGraph: { images },
    twitter: { images },
  }) as never;
  const title = () =>
    generateMetadata({ params: Promise.resolve({ code: "qr-code" }) }, parent);
  it("is the booth name, with its own share title and the root image", async () => {
    const meta = await title();
    expect(meta.title).toBe("Coffee");
    expect(meta.openGraph).toMatchObject({
      title: "Coffee | QKit",
      siteName: "QKit",
      images,
    });
    expect(meta.twitter).toMatchObject({ title: "Coffee | QKit", images });
  });
  it("falls back to Order for an unknown code", async () => {
    rpc.mockReset().mockResolvedValue({ data: null, error: null });
    const meta = await title();
    expect(meta.title).toBe("Order");
    expect(meta.openGraph).toMatchObject({ title: "Order | QKit" });
  });
  it("falls back to Order on an RPC error", async () => {
    rpc.mockReset().mockResolvedValue({ data: booth, error: { message: "x" } });
    expect((await title()).title).toBe("Order");
  });
});

describe("wait line", () => {
  const show = async (row: object = booth) => {
    rpc
      .mockReset()
      .mockResolvedValueOnce({ data: row, error: null })
      .mockResolvedValue({ data: null, error: null });
    render(await entry());
  };

  it("sits under the booth name with the estimate", async () => {
    waitLabel.mockResolvedValue("5-10 min");
    await show();
    expect(waitLabel).toHaveBeenCalledWith("a");
    expect(screen.getByText("5-10 min").closest("p")).toHaveTextContent(
      "Ready in about 5-10 min",
    );
  });

  it("reads naturally when nothing is waiting", async () => {
    waitLabel.mockResolvedValue("Any moment now");
    await show();
    expect(screen.getByText("Ready any moment now")).toBeInTheDocument();
  });

  it("is left out when there is no estimate", async () => {
    await show();
    expect(screen.queryByText(/Ready/)).not.toBeInTheDocument();
  });

  it.each([
    ["paused", { ...booth, is_active: false }],
    ["not taking orders", { ...booth, servable: false }],
  ])("is left out when the booth is %s", async (_, row) => {
    waitLabel.mockResolvedValue("5-10 min");
    await show(row);
    expect(screen.queryByText("5-10 min")).not.toBeInTheDocument();
  });

  it("is left out when the booth has sold out", async () => {
    waitLabel.mockResolvedValue("5-10 min");
    rpc
      .mockReset()
      .mockResolvedValueOnce({ data: booth, error: null })
      .mockResolvedValue({
        data: {
          remaining: {},
          held: {},
          left: 0,
          left_held: 0,
          max_per_order: null,
        },
        error: null,
      });
    render(await entry());
    expect(screen.getByText("Sold out")).toBeInTheDocument();
    expect(screen.queryByText("5-10 min")).not.toBeInTheDocument();
  });
});

describe("popular items", () => {
  const menu = Array.from({ length: 8 }, (_, i) => ({
    id: `i${i}`,
    name: `Item ${i}`,
    description: "",
    available: true,
  }));
  const show = async () => {
    rpc
      .mockReset()
      .mockResolvedValueOnce({
        data: { ...booth, menu_items: menu },
        error: null,
      })
      .mockResolvedValue({ data: null, error: null });
    render(await entry());
  };

  it("hands the order form only the best sellers' ids", async () => {
    sales.mockResolvedValue({
      orders: 10,
      quantities: new Map([
        ["i5", 9],
        ["i2", 4],
        ["i7", 2],
        ["i1", 1],
      ]),
    });
    await show();
    expect(sales).toHaveBeenCalledWith("a");
    expect(form).toHaveBeenCalledWith(
      expect.objectContaining({ popularIds: ["i5", "i2", "i7"] }),
    );
  });

  it("shows the menu without them when the read failed", async () => {
    await show();
    expect(form).toHaveBeenCalledWith(
      expect.objectContaining({ popularIds: [] }),
    );
  });
});
