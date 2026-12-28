// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { OrderStatusPoller } from "./order-status-poller";
import type { OrderStatus } from "@/lib/types";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { getOrderStatus, getWaitEstimate, pollOrder, confirmArrival, alerts } =
  vi.hoisted(() => {
    // The action is one call; tests drive its two halves apart.
    const getOrderStatus = vi.fn();
    const getWaitEstimate = vi.fn();
    return {
      getOrderStatus,
      getWaitEstimate,
      pollOrder: vi.fn(
        async (
          boothId: string,
          orderNumber: string,
          token: string,
          includeEstimate: boolean,
        ) => {
          const status = await getOrderStatus(boothId, orderNumber, token);
          if (!status) return null;
          return includeEstimate
            ? { status, wait: await getWaitEstimate() }
            : { status };
        },
      ),
      confirmArrival: vi.fn(),
      alerts: {
        isNotifySupported: vi.fn(() => true),
        notifyPermission: vi.fn((): NotificationPermission | null => "default"),
        requestNotifyPermission: vi.fn(
          async () => "granted" as NotificationPermission,
        ),
        fireReadyNotification: vi.fn(async () => undefined),
        playReadyChime: vi.fn(async () => true),
        unlockAudio: vi.fn(),
        vibrateReady: vi.fn(),
      },
    };
  });

vi.mock("./status-actions", () => ({ pollOrder, confirmArrival }));
vi.mock("@/lib/order-alerts", () => alerts);

const { subscribeToPush, savePushSubscription } = vi.hoisted(() => ({
  subscribeToPush: vi.fn(),
  savePushSubscription: vi.fn(),
}));
vi.mock("@/lib/push/client", () => ({ subscribeToPush }));
vi.mock("./push-actions", () => ({ savePushSubscription }));
const PUSH_SUB = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  keys: { p256dh: "p", auth: "a" },
};

// The one pill on the ticket opens the sheet; the browser row inside it is
// what actually arms alerts.
async function enableAlerts(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Alert me" }));
  await user.click(await screen.findByRole("button", { name: "Turn on" }));
}

type Slots = {
  telegramRow?: ReactNode;
  telegramConnected?: boolean;
  pickupSlot?: ReactNode;
  pickupScan?: boolean;
};
let activeSlots: Slots = {};

function renderPoller(
  initialStatus: OrderStatus = "preparing",
  awaitingPayment = false,
  requiresArrivalConfirm = true,
  paymentSent = awaitingPayment,
) {
  return render(
    <OrderStatusPoller
      boothId="b1"
      orderNumber="0007"
      // Different from orderNumber on purpose, to prove copy uses displayNumber.
      displayNumber="7"
      token="tok"
      initialStatus={initialStatus}
      boothName="Kopi Cart"
      placedAt="2026-07-04T00:00:00Z"
      awaitingPayment={awaitingPayment}
      paymentSent={paymentSent}
      requiresArrivalConfirm={requiresArrivalConfirm}
      {...activeSlots}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  activeSlots = {};
  alerts.isNotifySupported.mockReturnValue(true);
  alerts.notifyPermission.mockReturnValue("default");
  getWaitEstimate.mockResolvedValue({ seconds: null, ordersAhead: 0 });
  confirmArrival.mockResolvedValue({ success: true });
  subscribeToPush.mockResolvedValue(PUSH_SUB);
  savePushSubscription.mockResolvedValue({ success: true });
});

describe("OrderStatusPoller", () => {
  it("polls on mount and reflects a status change", async () => {
    getOrderStatus.mockResolvedValue("ready");
    renderPoller("preparing");

    await waitFor(() =>
      expect(screen.getByText("It's ready")).toBeInTheDocument(),
    );
    expect(getOrderStatus).toHaveBeenCalledWith("b1", "0007", "tok");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText("Come to the counter to collect it."),
    ).toBeInTheDocument();
  });

  it("alerts the customer when the order becomes ready", async () => {
    getOrderStatus.mockResolvedValue("ready");
    renderPoller("preparing");

    await waitFor(() =>
      expect(alerts.fireReadyNotification).toHaveBeenCalledWith(
        "Kopi Cart",
        "7",
        expect.any(String),
      ),
    );
    // Tab is visible in jsdom, so it chimes immediately.
    expect(alerts.playReadyChime).toHaveBeenCalled();
    expect(alerts.vibrateReady).toHaveBeenCalled();
  });

  it("does not repeat the order number in the ready box, the header's turns green instead", async () => {
    getOrderStatus.mockResolvedValue("ready");
    renderPoller("preparing");
    await screen.findByText("It's ready");
    expect(screen.queryByText("#7")).not.toBeInTheDocument();
  });

  it("shows a 'placed' time stamp once mounted", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    renderPoller("preparing");
    await waitFor(() =>
      expect(screen.getByText(/^Placed /)).toBeInTheDocument(),
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it("leaves the placed time to the header on a completed order", async () => {
    getOrderStatus.mockResolvedValue("completed");
    renderPoller("completed");
    await waitFor(() =>
      expect(screen.getByText("Collected. Enjoy!")).toBeInTheDocument(),
    );
    expect(screen.queryByText(/^Placed /)).not.toBeInTheDocument();
  });

  it("hides the placed stamp for a cancelled order", async () => {
    getOrderStatus.mockResolvedValue("cancelled");
    renderPoller("cancelled");
    // Let the mount clock effect run.
    await waitFor(() =>
      expect(screen.getByText("This order was cancelled")).toBeInTheDocument(),
    );
    expect(screen.queryByText(/^Placed /)).not.toBeInTheDocument();
    // A cancelled order has no place on the track, so none is drawn.
    expect(
      screen.queryByRole("list", { name: "Order progress" }),
    ).not.toBeInTheDocument();
  });

  it("does not poll once the order is in a terminal state", async () => {
    getOrderStatus.mockResolvedValue("completed");
    renderPoller("completed");

    // Give any stray microtasks a chance to run.
    await Promise.resolve();
    expect(getOrderStatus).not.toHaveBeenCalled();
    expect(screen.getByText("Collected. Enjoy!")).toBeInTheDocument();
  });

  it("shows all four stages from the start, with the current one marked", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    renderPoller("preparing");

    const track = screen.getByRole("list", { name: "Order progress" });
    const stages = Array.from(track.querySelectorAll("li"));
    // The finish is in sight for the whole wait, not revealed stage by stage.
    expect(stages.map((li) => li.textContent)).toEqual([
      "Received",
      "Preparing",
      "Ready",
      "Collected",
    ]);
    expect(stages.map((li) => li.getAttribute("aria-current"))).toEqual([
      null,
      "step",
      null,
      null,
    ]);
  });

  it("keeps Ready and Collected as separate stages", async () => {
    getOrderStatus.mockResolvedValue("completed");
    renderPoller("completed");
    const track = screen.getByRole("list", { name: "Order progress" });
    const current = track.querySelector('li[aria-current="step"]');
    // A collected order must not look like one still waiting on the shelf.
    expect(current?.textContent).toBe("Collected");
  });

  it("offers the alert opt-in, unlocks audio + requests permission on click", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    const user = userEvent.setup();
    renderPoller("preparing");

    await enableAlerts(user);

    expect(alerts.unlockAudio).toHaveBeenCalled();
    expect(alerts.requestNotifyPermission).toHaveBeenCalled();
    expect(await screen.findByText("On")).toBeInTheDocument();
  });

  it("shows a range-based wait estimate once one is available", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    getWaitEstimate.mockResolvedValue({ seconds: 300, ordersAhead: 2 });
    renderPoller("preparing");

    await waitFor(() =>
      expect(screen.getByText("4-6 min")).toBeInTheDocument(),
    );
  });

  it("falls back to a queue-position label for a queued order without a time estimate", async () => {
    getOrderStatus.mockResolvedValue("confirmed");
    getWaitEstimate.mockResolvedValue({ seconds: null, ordersAhead: 2 });
    renderPoller("confirmed");

    await waitFor(() =>
      expect(screen.getByText("2 orders ahead of you")).toBeInTheDocument(),
    );
  });

  it("shows no queue position once the order is preparing", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    getWaitEstimate.mockResolvedValue({ seconds: null, ordersAhead: 0 });
    renderPoller("preparing");

    await waitFor(() =>
      expect(screen.getByText("We're making it now")).toBeInTheDocument(),
    );
    expect(screen.queryByText(/next in line/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/ahead of you/i)).not.toBeInTheDocument();
  });

  it("does not show a wait estimate once the order is ready", async () => {
    getOrderStatus.mockResolvedValue("ready");
    getWaitEstimate.mockResolvedValue({ seconds: 300, ordersAhead: 2 });
    renderPoller("preparing");

    await waitFor(() =>
      expect(screen.getByText("It's ready")).toBeInTheDocument(),
    );
    expect(screen.queryByText("4-6 min")).not.toBeInTheDocument();
  });

  it("still arms (sound-only) where notifications are unsupported", async () => {
    // iOS Safari tab: no Notification API.
    alerts.isNotifySupported.mockReturnValue(false);
    alerts.notifyPermission.mockReturnValue(null);
    getOrderStatus.mockResolvedValue("preparing");
    const user = userEvent.setup();
    renderPoller("preparing");

    await enableAlerts(user);

    expect(alerts.unlockAudio).toHaveBeenCalled();
    expect(alerts.requestNotifyPermission).not.toHaveBeenCalled();
    expect(await screen.findByText("On")).toBeInTheDocument();
    expect(screen.getByText(/Chimes here/)).toBeInTheDocument();
  });
});

describe("OrderStatusPoller — payment sent, booth still checking it", () => {
  it("says the booth is checking the payment, and never asks to pay again", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    renderPoller("preparing", true);

    await waitFor(() =>
      expect(
        screen.getByText(
          "The booth is still checking your payment. Stay close.",
        ),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByText(/complete your payment/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/turns to Ready the moment it is/),
    ).not.toBeInTheDocument();
  });

  it("sends a ready order to the counter, where the payment gets checked", async () => {
    getOrderStatus.mockResolvedValue("ready");
    renderPoller("preparing", true);

    await waitFor(() =>
      expect(
        screen.getByText(
          "Come to the counter. The booth will check your payment there.",
        ),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByText(/pay before you collect/i),
    ).not.toBeInTheDocument();
  });

  it("tells a customer who paid for a cancelled order how to get a refund", async () => {
    getOrderStatus.mockResolvedValue("cancelled");
    renderPoller("cancelled", false, true, true);

    await waitFor(() =>
      expect(
        screen.getByText(
          "If you already paid, show this page to the booth for a refund.",
        ),
      ).toBeInTheDocument(),
    );
  });

  it("says nothing about refunds when a cancelled order was never paid", async () => {
    getOrderStatus.mockResolvedValue("cancelled");
    renderPoller("cancelled", false, true, false);

    await waitFor(() =>
      expect(
        screen.getByText("The booth will not be making it."),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText(/refund/i)).not.toBeInTheDocument();
  });

  it("shows the normal messages once payment is no longer outstanding", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    renderPoller("preparing", false);

    await waitFor(() =>
      expect(screen.getByText("We're making it now")).toBeInTheDocument(),
    );
    expect(
      screen.getByText(/turns to Ready the moment it is/),
    ).toBeInTheDocument();
  });
});

describe("OrderStatusPoller — arrival confirmation", () => {
  it("asks for the arrival tap, with no wait estimate, while pending", async () => {
    getOrderStatus.mockResolvedValue("pending");
    getWaitEstimate.mockResolvedValue({ seconds: 300, ordersAhead: 2 });
    renderPoller("pending");
    expect(
      await screen.findByRole("button", { name: /i'm here/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Tap when you're at the counter"),
    ).toBeInTheDocument();
    // Nothing is being made yet, so there is no wait to estimate.
    expect(screen.queryByText("About")).not.toBeInTheDocument();
  });

  it("calls confirmArrival and shows the progress view on success", async () => {
    getOrderStatus.mockResolvedValue("pending");
    renderPoller("pending");
    const user = userEvent.setup();
    const btn = await screen.findByRole("button", { name: /i'm here/i });
    getOrderStatus.mockResolvedValue("preparing");
    await user.click(btn);
    // The tap only asks; the dialog's yes is what starts the order.
    expect(screen.getByText("Are you at the counter?")).toBeInTheDocument();
    expect(confirmArrival).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Yes, I'm here" }));
    expect(confirmArrival).toHaveBeenCalledWith("b1", "0007", "tok");
    await waitFor(() =>
      expect(screen.getByText("We're making it now")).toBeInTheDocument(),
    );
  });

  it("stays on the arrival prompt when confirmArrival is rejected", async () => {
    getOrderStatus.mockResolvedValue("pending");
    confirmArrival.mockResolvedValueOnce({
      success: false,
      error: "Could not start your order. Try again.",
    });
    renderPoller("pending");
    const user = userEvent.setup();
    const btn = await screen.findByRole("button", { name: /i'm here/i });
    await user.click(btn);
    await user.click(screen.getByRole("button", { name: "Yes, I'm here" }));

    await waitFor(() => expect(confirmArrival).toHaveBeenCalled());
    expect(
      screen.getByRole("button", { name: /i'm here/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText("We're making it now")).not.toBeInTheDocument();
  });
});

describe("OrderStatusPoller arrival dialog", () => {
  it("starts nothing when the customer backs out", async () => {
    getOrderStatus.mockResolvedValue("pending");
    renderPoller("pending");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /i'm here/i }));
    await user.click(screen.getByRole("button", { name: "Not yet" }));
    expect(confirmArrival).not.toHaveBeenCalled();
  });
});

describe("OrderStatusPoller at a counter-scan booth", () => {
  const props = {
    boothId: "b1",
    orderNumber: "0007",
    displayNumber: "7",
    token: "tok",
    initialStatus: "pending" as const,
    boothName: "Kopi Cart",
    placedAt: "2026-07-04T00:00:00Z",
    paymentSent: false,
    requiresArrivalConfirm: true,
    arrivalMethod: "qr_scan" as const,
  };

  it("has no tap button and names the staff fallback", () => {
    getOrderStatus.mockResolvedValue("pending");
    render(<OrderStatusPoller {...props} awaitingPayment={false} />);
    expect(screen.queryByRole("button", { name: /i'm here/i })).toBeNull();
    expect(
      screen.getByText("Scan the code at the counter"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/tell the staff your order number/i),
    ).toBeInTheDocument();
  });

  it("words an unverified payment for the scan", () => {
    getOrderStatus.mockResolvedValue("pending");
    render(<OrderStatusPoller {...props} awaitingPayment />);
    expect(
      screen.getByText(/scan the code at the counter after that/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/i'm here/i)).toBeNull();
  });
});

describe("OrderStatusPoller when the arrival method could not be read", () => {
  it.each([false, true])(
    "has no tap button and words both ways (unpaid: %s)",
    (unpaid) => {
      getOrderStatus.mockResolvedValue("pending");
      render(
        <OrderStatusPoller
          boothId="b1"
          orderNumber="0007"
          displayNumber="7"
          token="tok"
          initialStatus="pending"
          boothName="Kopi Cart"
          placedAt="2026-07-04T00:00:00Z"
          paymentSent={false}
          awaitingPayment={unpaid}
          requiresArrivalConfirm
          arrivalMethod="unknown"
        />,
      );
      expect(screen.queryByRole("button", { name: /i'm here/i })).toBeNull();
      expect(
        screen.getByText(
          /scan the code at the counter if there is one, or reload this page\. you can also ask the staff/i,
        ),
      ).toBeInTheDocument();
    },
  );
});

describe("OrderStatusPoller — vendor-accept gate (no printer, no arrival confirm)", () => {
  it("shows no self-start button, and never calls confirmArrival", async () => {
    getOrderStatus.mockResolvedValue("pending");
    renderPoller("pending", false, false);
    expect(await screen.findByText("We've got your order")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /i'm here/i }),
    ).not.toBeInTheDocument();
    expect(confirmArrival).not.toHaveBeenCalled();
  });
});

describe("OrderStatusPoller: elapsed stamp", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("moves the placed stamp on as time passes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-07-04T00:05:10Z"));
    getOrderStatus.mockResolvedValue("preparing");
    renderPoller("preparing");
    expect(await screen.findByText("Placed 5 min ago")).toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(60_000);
    expect(await screen.findByText("Placed 6 min ago")).toBeInTheDocument();
  });
});

describe("OrderStatusPoller: lost connection", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("says so after two checks in a row fail, and stops once one succeeds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getOrderStatus.mockRejectedValue(new Error("offline"));
    renderPoller("preparing");

    await vi.advanceTimersByTimeAsync(100);
    expect(screen.queryByText(/no connection/i)).not.toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(5100);
    expect(await screen.findByText(/no connection/i)).toBeInTheDocument();

    getOrderStatus.mockResolvedValue("preparing");
    await vi.advanceTimersByTimeAsync(5100);
    await waitFor(() =>
      expect(screen.queryByText(/no connection/i)).not.toBeInTheDocument(),
    );
  });

  it("treats a check the server could not answer as a miss too", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getOrderStatus.mockResolvedValue(null);
    renderPoller("preparing");

    await vi.advanceTimersByTimeAsync(5200);
    expect(await screen.findByText(/no connection/i)).toBeInTheDocument();
  });
});

describe("OrderStatusPoller: offline phone", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows a calm notice while offline, keeps the status, and clears it on the next good poll", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    renderPoller("preparing");
    await waitFor(() => expect(getOrderStatus).toHaveBeenCalled());
    expect(screen.queryByText(/no connection/i)).not.toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    const notice = await screen.findByText(
      "No connection. We'll update this page when you're back online.",
    );
    expect(notice).toHaveAttribute("aria-live", "polite");
    expect(screen.getByText("We're making it now")).toBeInTheDocument();

    getOrderStatus.mockClear();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(getOrderStatus).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByText(/no connection/i)).not.toBeInTheDocument(),
    );
  });

  it("shows the notice from the first render when the phone starts offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    getOrderStatus.mockRejectedValue(new Error("offline"));
    renderPoller("preparing");
    expect(await screen.findByText(/back online/i)).toBeInTheDocument();
  });

  it("polls exactly once when the tab becomes visible again", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    renderPoller("preparing");
    await waitFor(() => expect(getOrderStatus).toHaveBeenCalled());

    getOrderStatus.mockClear();
    getWaitEstimate.mockClear();
    const visibility = vi.spyOn(document, "visibilityState", "get");
    visibility.mockReturnValue("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    visibility.mockReturnValue("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(getOrderStatus).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(getOrderStatus).toHaveBeenCalledTimes(1);
    expect(getWaitEstimate).toHaveBeenCalledTimes(1);
  });

  it("keeps the notice when the tab returns while the phone is still offline", async () => {
    getOrderStatus.mockRejectedValue(new Error("offline"));
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderPoller("preparing");
    await screen.findByText(/back online/i);

    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByText(/back online/i)).toBeInTheDocument();
  });

  it("does not poll on reconnect once the order is finished", async () => {
    getOrderStatus.mockResolvedValue("completed");
    renderPoller("completed");
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(getOrderStatus).not.toHaveBeenCalled();
  });
});

function renderWithSlots(initialStatus: OrderStatus, slots: Slots) {
  activeSlots = slots;
  return renderPoller(initialStatus);
}

describe("OrderStatusPoller: alert sheet", () => {
  it("opens a sheet with browser and Telegram rows and the footer", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    const user = userEvent.setup();
    renderWithSlots("preparing", {
      telegramRow: (
        <a href="https://t.me/merqobot?start=tok">Connect Telegram</a>
      ),
    });

    expect(screen.queryByText("This browser")).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Alert me" }));

    expect(await screen.findByText("This browser")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Connect Telegram" }),
    ).toHaveAttribute("href", "https://t.me/merqobot?start=tok");
    expect(screen.getByText("How alerts work")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Privacy Policy" }),
    ).toHaveAttribute("href", "/legal/privacy");
  });

  it("shows the pill as on once the browser row is turned on", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    const user = userEvent.setup();
    renderPoller("preparing");

    await enableAlerts(user);

    expect(await screen.findByText("On")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Alerts on", hidden: true }),
    ).toBeInTheDocument();
  });

  it("shows the pill as on when only Telegram is connected", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    renderWithSlots("preparing", { telegramConnected: true });

    expect(
      await screen.findByRole("button", { name: "Alerts on" }),
    ).toBeInTheDocument();
  });

  it("shows the Keep this page open line only while waiting", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    const { unmount } = renderPoller("preparing");
    expect(screen.getByText(/Keep this page open/)).toBeInTheDocument();
    unmount();
    renderPoller("ready");
    expect(screen.queryByText(/Keep this page open/)).not.toBeInTheDocument();
  });

  it("drops the pill when ready and shows the pickup slot in its place", async () => {
    getOrderStatus.mockResolvedValue("ready");
    renderWithSlots("ready", {
      pickupSlot: <div data-testid="pickup-slot" />,
    });

    expect(
      screen.queryByRole("button", { name: /Alert/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("pickup-slot")).toBeInTheDocument();
  });

  it("offers only This browser and Telegram in the Alert me sheet", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    const user = userEvent.setup();
    renderWithSlots("preparing", { telegramRow: <p>Telegram row</p> });

    await user.click(await screen.findByRole("button", { name: "Alert me" }));

    expect(await screen.findByText("This browser")).toBeInTheDocument();
    expect(screen.getByText("Telegram row")).toBeInTheDocument();
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
    expect(screen.queryByText(/email/i)).not.toBeInTheDocument();
  });

  it("holds the QR's space, with no counter line, when a poll flips to ready at a pickup scan booth", async () => {
    getOrderStatus.mockResolvedValue("ready");
    renderWithSlots("preparing", {
      pickupScan: true,
      pickupSlot: <p>Show your number 7 at the counter</p>,
    });

    expect(await screen.findByTestId("pickup-placeholder")).toBeInTheDocument();
    expect(screen.queryByText(/at the counter/)).not.toBeInTheDocument();
  });

  it("uses the server slot straight away once the server renders ready", async () => {
    getOrderStatus.mockResolvedValue("ready");
    renderWithSlots("ready", {
      pickupScan: true,
      pickupSlot: <div data-testid="pickup-slot" />,
    });

    expect(screen.getByTestId("pickup-slot")).toBeInTheDocument();
    expect(screen.queryByTestId("pickup-placeholder")).not.toBeInTheDocument();
  });

  it("labels the browser row and pill Sound only when notifications are blocked", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    alerts.requestNotifyPermission.mockResolvedValueOnce("denied");
    const user = userEvent.setup();
    renderPoller("preparing");

    await enableAlerts(user);

    expect(await screen.findAllByText("Sound only")).toHaveLength(2);
    expect(screen.queryByText("On")).not.toBeInTheDocument();
    expect(screen.getByText(/blocked in this browser/)).toBeInTheDocument();
    expect(alerts.unlockAudio).toHaveBeenCalled();
  });

  it("links the How alerts work button to its panel", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    const user = userEvent.setup();
    renderPoller("preparing");

    await user.click(await screen.findByRole("button", { name: "Alert me" }));
    const how = await screen.findByRole("button", { name: "How alerts work" });
    expect(how).toHaveAttribute("aria-expanded", "false");
    await user.click(how);

    expect(how).toHaveAttribute("aria-expanded", "true");
    const panelId = how.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    expect(document.getElementById(panelId as string)).toHaveTextContent(
      /alerts you while this page is open/,
    );
  });

  it("shows no pill or pickup slot once collected", async () => {
    getOrderStatus.mockResolvedValue("completed");
    renderWithSlots("completed", {
      pickupSlot: <div data-testid="pickup-slot" />,
    });

    expect(
      screen.queryByRole("button", { name: /Alert/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("pickup-slot")).not.toBeInTheDocument();
  });
});

describe("OrderStatusPoller: web push", () => {
  it("subscribes and saves push after the customer allows notifications", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    const user = userEvent.setup();
    renderPoller("preparing");

    await enableAlerts(user);

    await waitFor(() =>
      expect(savePushSubscription).toHaveBeenCalledWith(
        "b1",
        "0007",
        "tok",
        PUSH_SUB,
      ),
    );
  });

  it("does not subscribe when the customer declines notifications", async () => {
    getOrderStatus.mockResolvedValue("preparing");
    alerts.requestNotifyPermission.mockResolvedValueOnce("denied");
    const user = userEvent.setup();
    renderPoller("preparing");

    await enableAlerts(user);

    await waitFor(() => expect(alerts.playReadyChime).toHaveBeenCalled());
    expect(subscribeToPush).not.toHaveBeenCalled();
    expect(savePushSubscription).not.toHaveBeenCalled();
    expect(
      await screen.findByText(/blocked in this browser's settings/i),
    ).toBeInTheDocument();
  });

  it("subscribes on load when permission was granted on an earlier visit", async () => {
    alerts.notifyPermission.mockReturnValue("granted");
    getOrderStatus.mockResolvedValue("preparing");
    renderPoller("preparing");

    await waitFor(() =>
      expect(savePushSubscription).toHaveBeenCalledWith(
        "b1",
        "0007",
        "tok",
        PUSH_SUB,
      ),
    );
  });

  it("does not subscribe on load once the order is ready", async () => {
    alerts.notifyPermission.mockReturnValue("granted");
    getOrderStatus.mockResolvedValue("ready");
    renderPoller("ready");

    await screen.findByText("It's ready");
    expect(subscribeToPush).not.toHaveBeenCalled();
  });

  it("saves nothing where push is unavailable, and the opt-in still arms", async () => {
    subscribeToPush.mockResolvedValue(null);
    getOrderStatus.mockResolvedValue("preparing");
    const user = userEvent.setup();
    renderPoller("preparing");

    await enableAlerts(user);

    expect(await screen.findByText("On")).toBeInTheDocument();
    expect(subscribeToPush).toHaveBeenCalled();
    expect(savePushSubscription).not.toHaveBeenCalled();
  });

  it("keeps the opt-in working when saving the subscription fails", async () => {
    savePushSubscription.mockRejectedValue(new Error("offline"));
    getOrderStatus.mockResolvedValue("preparing");
    const user = userEvent.setup();
    renderPoller("preparing");

    await enableAlerts(user);

    expect(await screen.findByText("On")).toBeInTheDocument();
  });
});

describe("OrderStatusPoller at an arrival booth with an unverified payment", () => {
  const BUTTON = { name: "I'm here, start my order" };

  it("hides the button and says the booth is checking the payment", () => {
    getOrderStatus.mockResolvedValue("pending");
    renderPoller("pending", true);

    expect(screen.queryByRole("button", BUTTON)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'The booth is checking your payment. You can tap "I\'m here" after that.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Tap when you're at the counter"),
    ).not.toBeInTheDocument();
  });

  it("shows the button, without a remount, once the payment is confirmed", () => {
    getOrderStatus.mockResolvedValue("pending");
    const props = {
      boothId: "b1",
      orderNumber: "0007",
      displayNumber: "7",
      token: "tok",
      initialStatus: "pending" as const,
      boothName: "Kopi Cart",
      placedAt: "2026-07-04T00:00:00Z",
      paymentSent: true,
      requiresArrivalConfirm: true,
    };
    const { rerender } = render(
      <OrderStatusPoller {...props} awaitingPayment />,
    );
    expect(screen.queryByRole("button", BUTTON)).not.toBeInTheDocument();

    // The pay panel's router.refresh() re-renders the page with new props.
    rerender(<OrderStatusPoller {...props} awaitingPayment={false} />);
    expect(screen.getByRole("button", BUTTON)).toBeInTheDocument();
  });
});

describe("OrderStatusPoller: estimate cadence", () => {
  const asked = () => pollOrder.mock.calls.map((call) => call[3]);

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getOrderStatus.mockResolvedValue("confirmed");
    getWaitEstimate.mockResolvedValue({ seconds: null, ordersAhead: 2 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const tick = () => act(() => vi.advanceTimersByTimeAsync(5000));
  const setVisibility = async (state: DocumentVisibilityState) => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(10);
    });
  };

  it("asks on the first poll, then every third tick, keeping it on screen", async () => {
    renderPoller("confirmed");
    await act(() => vi.advanceTimersByTimeAsync(100));
    for (let i = 0; i < 3; i++) await tick();

    expect(asked()).toEqual([true, false, false, true]);
    expect(screen.getByText(/ahead of you/i)).toBeDefined();
  });

  it("asks again on the tick after a status change", async () => {
    renderPoller("confirmed");
    await act(() => vi.advanceTimersByTimeAsync(100));
    getOrderStatus.mockResolvedValue("preparing");
    await tick();
    await tick();

    expect(asked().slice(0, 3)).toEqual([true, false, true]);
  });

  it("asks again on return to the tab", async () => {
    renderPoller("confirmed");
    await act(() => vi.advanceTimersByTimeAsync(100));
    await setVisibility("hidden");
    await setVisibility("visible");

    expect(asked()).toEqual([true, true]);
  });

  it("asks a failed estimate again at the normal pace, not the next tick", async () => {
    getWaitEstimate.mockResolvedValue(null);
    renderPoller("confirmed");
    await act(() => vi.advanceTimersByTimeAsync(100));
    for (let i = 0; i < 3; i++) await tick();

    expect(asked()).toEqual([true, false, false, true]);
  });

  it("asks on the next tick when the whole poll failed", async () => {
    getOrderStatus.mockResolvedValueOnce(null);
    renderPoller("confirmed");
    await act(() => vi.advanceTimersByTimeAsync(100));
    await tick();

    expect(asked()).toEqual([true, true]);
  });

  // One estimate period: the ask and the two ticks without one.
  const period = async () => {
    for (let i = 0; i < 3; i++) await tick();
  };

  it("takes the estimate off the screen after three failures in a row", async () => {
    renderPoller("confirmed");
    await act(() => vi.advanceTimersByTimeAsync(100));
    getWaitEstimate.mockResolvedValue(null);
    await period();
    await period();
    expect(screen.getByText(/ahead of you/i)).toBeDefined();
    await period();

    expect(screen.queryByText(/ahead of you/i)).toBeNull();
  });

  it("counts failures afresh after an estimate arrives", async () => {
    renderPoller("confirmed");
    await act(() => vi.advanceTimersByTimeAsync(100));
    getWaitEstimate.mockResolvedValue(null);
    await period();
    await period();
    getWaitEstimate.mockResolvedValue({ seconds: null, ordersAhead: 2 });
    await period();
    getWaitEstimate.mockResolvedValue(null);
    await period();
    await period();

    expect(screen.getByText(/ahead of you/i)).toBeDefined();
  });
});
