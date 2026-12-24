// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueueDisplay } from "./queue-display";
import type { QueueDisplayOrder } from "./actions";

const { getBoothQueueDisplay, alerts } = vi.hoisted(() => ({
  getBoothQueueDisplay: vi.fn(),
  alerts: {
    playReadyChime: vi.fn(async () => true),
    unlockAudio: vi.fn(),
  },
}));

vi.mock("./actions", async () => {
  const actual = await vi.importActual<typeof import("./actions")>("./actions");
  return { ...actual, getBoothQueueDisplay };
});
vi.mock("@/lib/order-alerts", () => alerts);

// A tile emphasizes the number's trailing digit in its own <span> (see
// splitTrailingDigit), so its text is split across elements — a plain
// string getByText can't match that (TRL's own hint: use a function
// matcher). Scoped to the tile's own size class so its (identical-text,
// single-tile) wrapping flex container isn't also a match.
function byOrderNumber(number: string) {
  return (_content: string, element: Element | null) =>
    element?.textContent === number;
}
const PREPARING_TILE_OPTS = { selector: '[data-tile="preparing"]' };
const READY_TILE_OPTS = { selector: '[data-tile="ready"]' };

function renderDisplay(initialOrders: QueueDisplayOrder[]) {
  return render(
    <QueueDisplay
      boothId="b1"
      boothName="Kopi Cart"
      initialOrders={initialOrders}
      code="abc123"
    />,
  );
}

const PREPARING: QueueDisplayOrder = {
  orderNumber: "0001",
  displayNumber: "001",
  status: "preparing",
};
const READY: QueueDisplayOrder = {
  orderNumber: "0002",
  displayNumber: "002",
  status: "ready",
};

beforeEach(() => {
  vi.clearAllMocks();
  getBoothQueueDisplay.mockResolvedValue([]);
});

describe("QueueDisplay", () => {
  it("shows both column headings and no QR by default", () => {
    window.localStorage.clear();
    renderDisplay([PREPARING]);

    expect(screen.getByText("Preparing")).toBeInTheDocument();
    expect(screen.getByText("Ready for pickup")).toBeInTheDocument();
    expect(screen.queryByTitle("Ordering QR code")).toBeNull();
    expect(screen.queryByText("Order here")).toBeNull();
  });

  it("starts the text size at 85% when nothing is stored", () => {
    window.localStorage.clear();
    renderDisplay([PREPARING]);

    expect(
      screen.getByRole("button", { name: "Reset text size" }),
    ).toBeInTheDocument();
  });

  describe("QR overlay", () => {
    const KEY = "qkit.display.qrOverlay.b1";

    beforeEach(() => {
      window.localStorage.clear();
    });

    it("opens a full overlay with the copy from Show QR and remembers it", async () => {
      const user = userEvent.setup();
      renderDisplay([PREPARING]);

      await user.click(screen.getByRole("button", { name: /Show QR/ }));

      expect(screen.getByText("Order here")).toBeInTheDocument();
      expect(screen.getByTitle("Ordering QR code")).toBeInTheDocument();
      expect(
        screen.getByText(
          /Scan to order and pay on your phone\. Then keep an eye on this screen: your number shows here when it's ready\./,
        ),
      ).toBeInTheDocument();
      expect(window.localStorage.getItem(KEY)).toBe("1");
    });

    it("Close hides the overlay and clears the stored flag", async () => {
      const user = userEvent.setup();
      renderDisplay([PREPARING]);
      await user.click(screen.getByRole("button", { name: /Show QR/ }));

      await user.click(screen.getByRole("button", { name: /Close/ }));

      expect(screen.queryByTitle("Ordering QR code")).toBeNull();
      expect(window.localStorage.getItem(KEY)).toBeNull();
    });

    it("restores a stored open state after mount", async () => {
      window.localStorage.setItem(KEY, "1");
      renderDisplay([PREPARING]);

      await waitFor(() =>
        expect(screen.getByTitle("Ordering QR code")).toBeInTheDocument(),
      );
    });

    it("ignores the old qrHidden key", () => {
      window.localStorage.setItem("qkit.display.qrHidden.b1", "1");
      renderDisplay([PREPARING]);

      expect(screen.queryByTitle("Ordering QR code")).toBeNull();
    });

    describe("auto-dismiss", () => {
      const NEW: QueueDisplayOrder = {
        orderNumber: "0009",
        displayNumber: "009",
        status: "preparing",
      };

      async function advance(ms: number) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });
      }
      const dialog = () => screen.queryByTitle("Ordering QR code");

      beforeEach(() => {
        vi.useFakeTimers();
      });
      afterEach(() => {
        vi.useRealTimers();
      });

      it("stays open when polls return the same orders", async () => {
        getBoothQueueDisplay.mockResolvedValue([PREPARING]);
        renderDisplay([PREPARING]);
        fireEvent.click(screen.getByRole("button", { name: /Show QR/ }));
        await advance(0);
        await advance(5000);
        await advance(5000);

        expect(dialog()).toBeInTheDocument();
      });

      it("dismisses and persists hidden when a poll brings a never-seen order", async () => {
        getBoothQueueDisplay.mockResolvedValue([PREPARING]);
        renderDisplay([PREPARING]);
        fireEvent.click(screen.getByRole("button", { name: /Show QR/ }));
        await advance(0);
        await advance(5000);
        expect(dialog()).toBeInTheDocument();

        getBoothQueueDisplay.mockResolvedValue([PREPARING, NEW]);
        await advance(5000);

        expect(dialog()).toBeNull();
        expect(window.localStorage.getItem(KEY)).toBeNull();
      });

      it("does not dismiss for an order that arrived between the last poll and opening", async () => {
        getBoothQueueDisplay.mockResolvedValue([PREPARING]);
        renderDisplay([PREPARING]);
        await advance(0);
        getBoothQueueDisplay.mockResolvedValue([PREPARING, NEW]);
        fireEvent.click(screen.getByRole("button", { name: /Show QR/ }));
        await advance(5000);
        await advance(5000);

        expect(dialog()).toBeInTheDocument();
      });

      it("stays open after a reload with a stored open flag and existing orders", async () => {
        window.localStorage.setItem(KEY, "1");
        getBoothQueueDisplay.mockResolvedValue([PREPARING, READY]);
        renderDisplay([]);
        await advance(0);
        await advance(5000);

        expect(dialog()).toBeInTheDocument();
      });

      it("does not dismiss for a number that disappears and reappears", async () => {
        getBoothQueueDisplay.mockResolvedValue([PREPARING, READY]);
        renderDisplay([PREPARING, READY]);
        fireEvent.click(screen.getByRole("button", { name: /Show QR/ }));
        await advance(0);
        await advance(5000);
        getBoothQueueDisplay.mockResolvedValue([READY]);
        await advance(5000);
        expect(dialog()).toBeInTheDocument();
        getBoothQueueDisplay.mockResolvedValue([PREPARING, READY]);
        await advance(5000);
        getBoothQueueDisplay.mockResolvedValue([PREPARING]);
        await advance(5000);

        expect(dialog()).toBeInTheDocument();
      });

      it("ignores a poll that started before the overlay opened", async () => {
        let release: (v: QueueDisplayOrder[]) => void = () => {};
        getBoothQueueDisplay.mockImplementationOnce(
          () =>
            new Promise<QueueDisplayOrder[]>((resolve) => {
              release = resolve;
            }),
        );
        getBoothQueueDisplay.mockResolvedValue([PREPARING]);
        renderDisplay([PREPARING]);
        await advance(0);
        fireEvent.click(screen.getByRole("button", { name: /Show QR/ }));
        await advance(5000);
        await act(async () => {
          release([PREPARING, NEW]);
        });

        expect(dialog()).toBeInTheDocument();
      });
    });

    it("moves focus to Close on open and back to Show QR on close", async () => {
      const user = userEvent.setup();
      renderDisplay([PREPARING]);
      const show = screen.getByRole("button", { name: /Show QR/ });

      await user.click(show);
      expect(screen.getByRole("button", { name: /Close/ })).toHaveFocus();
      expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");

      await user.click(screen.getByRole("button", { name: /Close/ }));
      expect(screen.getByRole("button", { name: /Show QR/ })).toHaveFocus();
    });

    it("closes on Escape and persists hidden", async () => {
      const user = userEvent.setup();
      renderDisplay([PREPARING]);
      await user.click(screen.getByRole("button", { name: /Show QR/ }));

      await user.keyboard("{Escape}");

      expect(screen.queryByTitle("Ordering QR code")).toBeNull();
      expect(window.localStorage.getItem(KEY)).toBeNull();
    });

    it("makes the page behind the overlay inert while it is open", async () => {
      const user = userEvent.setup();
      getBoothQueueDisplay.mockResolvedValue([PREPARING]);
      renderDisplay([PREPARING]);
      const heading = screen.getByText("Preparing");
      expect(heading.closest("[inert]")).toBeNull();

      await user.click(screen.getByRole("button", { name: /Show QR/ }));

      expect(heading.closest("[inert]")).not.toBeNull();
    });

    it("does not crash when storage throws", async () => {
      const user = userEvent.setup();
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("denied");
      });
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("denied");
      });
      vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
        throw new Error("denied");
      });
      try {
        renderDisplay([PREPARING]);
        await user.click(screen.getByRole("button", { name: /Show QR/ }));
        expect(screen.getByTitle("Ordering QR code")).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: /Close/ }));
        expect(screen.queryByTitle("Ordering QR code")).toBeNull();
      } finally {
        vi.restoreAllMocks();
      }
    });
  });

  it("shows the check-your-phone hint in a footer, not under the Ready heading", () => {
    renderDisplay([PREPARING]);
    const hint = screen.getByText("Number up? Check your phone, then collect.");
    expect(hint.tagName).toBe("FOOTER");
    expect(screen.queryByText(/See your number\?/)).toBeNull();
  });

  it("shows the customer name under the number only when displayName is present", () => {
    renderDisplay([
      { ...PREPARING, displayName: "Ada" },
      { ...READY, displayName: "Grace" },
      { orderNumber: "0003", displayNumber: "003", status: "preparing" },
    ]);

    expect(screen.getByText("Ada")).toBeInTheDocument();
    expect(screen.getByText("Grace")).toBeInTheDocument();
    const noName = screen.getByText(byOrderNumber("003"), PREPARING_TILE_OPTS);
    expect(noName.querySelector("span.truncate")).toBeNull();
  });

  it("scrolls the Preparing tiles below sm instead of clipping them", () => {
    renderDisplay([PREPARING]);
    const tile = screen.getByText(byOrderNumber("001"), PREPARING_TILE_OPTS);
    const tiles = tile.parentElement as HTMLElement;
    expect(tiles).toHaveClass(
      "min-h-0",
      "overflow-y-auto",
      "sm:overflow-hidden",
    );
  });

  it("groups orders into Preparing and Ready for pickup", () => {
    renderDisplay([PREPARING, READY]);

    const preparing = screen.getByText("Preparing").closest("section")!;
    const ready = screen.getByText("Ready for pickup").closest("section")!;
    expect(preparing).toHaveTextContent("001");
    expect(ready).toHaveTextContent("002");
  });

  it("shows only the big headline when nothing is queued", () => {
    renderDisplay([]);

    expect(screen.getByText("Orders will appear here")).toBeInTheDocument();
    expect(screen.queryByText("None yet")).toBeNull();
  });

  it("shows None yet in both columns when only one has orders", () => {
    const { unmount } = renderDisplay([READY]);
    expect(screen.queryByText("Orders will appear here")).toBeNull();
    expect(screen.getAllByText("None yet")).toHaveLength(1);
    expect(
      within(screen.getByText("Preparing").closest("section")!).getByText(
        "None yet",
      ),
    ).toBeInTheDocument();
    unmount();

    renderDisplay([PREPARING]);
    expect(
      within(
        screen.getByText("Ready for pickup").closest("section")!,
      ).getByText("None yet"),
    ).toBeInTheDocument();
  });

  it("hides vendor controls after idle and shows them again on interaction", () => {
    vi.useFakeTimers();
    try {
      renderDisplay([]);
      const wrapper = () =>
        screen.getByRole("button", { name: /enable sound/i }).parentElement!;

      expect(wrapper()).toHaveAttribute("data-controls-visible", "true");
      act(() => {
        vi.advanceTimersByTime(5100);
      });
      expect(wrapper()).toHaveAttribute("data-controls-visible", "false");

      act(() => {
        window.dispatchEvent(new Event("mousemove"));
      });
      expect(wrapper()).toHaveAttribute("data-controls-visible", "true");

      act(() => {
        vi.advanceTimersByTime(5100);
      });
      expect(wrapper()).toHaveAttribute("data-controls-visible", "false");
      act(() => {
        window.dispatchEvent(new Event("focusin"));
      });
      expect(wrapper()).toHaveAttribute("data-controls-visible", "true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("polls on mount and reflects updated order data", async () => {
    getBoothQueueDisplay.mockResolvedValue([
      { ...PREPARING, displayNumber: "001" },
    ]);
    renderDisplay([]);

    await waitFor(() =>
      expect(getBoothQueueDisplay).toHaveBeenCalledWith("b1"),
    );
    await waitFor(() =>
      expect(
        screen.getByText("Preparing").closest("section"),
      ).toHaveTextContent("001"),
    );
  });

  it("stamps a tile the moment it transitions to ready, silently by default", async () => {
    getBoothQueueDisplay.mockResolvedValue([{ ...PREPARING, status: "ready" }]);
    renderDisplay([PREPARING]);

    await waitFor(() => {
      const tile = screen.getByText(byOrderNumber("001"), READY_TILE_OPTS);
      expect(tile).toHaveClass("fade-rise");
      expect(tile).toHaveClass("bg-primary"); // fresh: solid fill
    });
    expect(alerts.playReadyChime).not.toHaveBeenCalled();
  });

  it("renders an order already ready before the page loaded as aged, not fresh", async () => {
    getBoothQueueDisplay.mockResolvedValue([READY]);
    renderDisplay([READY]);

    await waitFor(() => expect(getBoothQueueDisplay).toHaveBeenCalled());
    const tile = screen.getByText(byOrderNumber("002"), READY_TILE_OPTS);
    expect(tile).not.toHaveClass("fade-rise");
    expect(tile).toHaveClass("bg-primary/10"); // aged: muted tint, not solid
  });

  it("unlocks audio and hides its own button once sound is enabled", async () => {
    const user = userEvent.setup();
    renderDisplay([]);

    await user.click(screen.getByRole("button", { name: /Enable sound/ }));

    expect(alerts.unlockAudio).toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: /Enable sound/ }),
    ).not.toBeInTheDocument();
  });

  it("keeps showing the last good state on a transient poll failure", async () => {
    getBoothQueueDisplay.mockResolvedValue(null);
    renderDisplay([PREPARING]);

    await waitFor(() => expect(getBoothQueueDisplay).toHaveBeenCalled());
    expect(
      screen.getByText(byOrderNumber("001"), PREPARING_TILE_OPTS),
    ).toBeInTheDocument();
  });

  it("caps how many preparing tiles it renders, no scrolling on a TV screen", () => {
    const many = Array.from({ length: 15 }, (_, i) => ({
      orderNumber: String(i + 1).padStart(4, "0"),
      displayNumber: String(i + 1).padStart(3, "0"),
      status: "preparing" as const,
    }));
    renderDisplay(many);

    const section = screen.getByText("Preparing").closest("section")!;
    expect(section.querySelectorAll('[data-tile="preparing"]')).toHaveLength(
      12,
    );
    expect(section).toHaveTextContent("+3 more preparing");
  });

  it("caps how many ready tiles it renders", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      orderNumber: String(i + 1).padStart(4, "0"),
      displayNumber: String(i + 1).padStart(3, "0"),
      status: "ready" as const,
    }));
    renderDisplay(many);

    const section = screen.getByText("Ready for pickup").closest("section")!;
    expect(section.querySelectorAll('[data-tile="ready"]')).toHaveLength(8);
    expect(section).toHaveTextContent("+2 more ready");
  });

  it("keeps ready tiles in the order the server sends, a fresh one is not pulled forward", async () => {
    // The server already sorts the Ready group most-recently-readied first;
    // freshness is a visual cue only, so a tile never jumps to the front and
    // later drops back.
    const aged: QueueDisplayOrder = {
      orderNumber: "0009",
      displayNumber: "009",
      status: "ready",
    };
    getBoothQueueDisplay.mockResolvedValue([
      aged,
      { ...PREPARING, status: "ready" },
    ]);
    renderDisplay([aged, PREPARING]);

    const section = screen.getByText("Ready for pickup").closest("section")!;
    await waitFor(() =>
      expect(
        within(section).getByText(byOrderNumber("001"), READY_TILE_OPTS),
      ).toHaveClass("bg-primary"),
    );
    const tiles = [...section.querySelectorAll('[data-tile="ready"]')].map(
      (t) => t.textContent,
    );
    expect(tiles).toEqual(["009", "001"]);
  });

  it("caps the ready column from the front of the server order and counts the rest", () => {
    const many = Array.from({ length: 11 }, (_, i) => ({
      orderNumber: String(i + 1).padStart(4, "0"),
      displayNumber: String(i + 1).padStart(3, "0"),
      status: "ready" as const,
    }));
    renderDisplay(many);

    const section = screen.getByText("Ready for pickup").closest("section")!;
    const tiles = [...section.querySelectorAll('[data-tile="ready"]')].map(
      (t) => t.textContent,
    );
    expect(tiles).toEqual([
      "001",
      "002",
      "003",
      "004",
      "005",
      "006",
      "007",
      "008",
    ]);
    expect(section).toHaveTextContent("+3 more ready");
  });
});

describe("QueueDisplay lost connection", () => {
  const ALERT = /Reconnecting\. Orders may be out of date\./;

  const wait = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T06:30:00Z"));
    getBoothQueueDisplay.mockResolvedValue([PREPARING]);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("warns after 3 failed refreshes with the last update time, keeps the queue and clears on success", async () => {
    renderDisplay([PREPARING]);
    await wait(5_000);
    getBoothQueueDisplay
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(null);

    await wait(10_000);
    expect(screen.queryByText(ALERT)).toBeNull();

    await wait(5_000);
    expect(screen.getByRole("alert")).toHaveTextContent(ALERT);
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Last updated 2:30\spm/i,
    );
    expect(
      screen.getByText(byOrderNumber("001"), PREPARING_TILE_OPTS),
    ).toBeInTheDocument();

    await wait(5_000);
    expect(screen.queryByText(ALERT)).toBeNull();
  });

  it("counts only failures in a row", async () => {
    getBoothQueueDisplay
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce([PREPARING])
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    renderDisplay([PREPARING]);
    await wait(20_000);

    expect(screen.queryByText(ALERT)).toBeNull();
  });

  it("counts a refresh that never answers as a failure", async () => {
    getBoothQueueDisplay.mockReturnValue(new Promise(() => {}));
    renderDisplay([PREPARING]);
    await wait(45_000);

    expect(screen.getByRole("alert")).toHaveTextContent(ALERT);
  });
});
