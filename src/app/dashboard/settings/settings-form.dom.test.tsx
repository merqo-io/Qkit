// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { toast } from "sonner";
import userEvent from "@testing-library/user-event";

const updateBoardSettings = vi.fn();
vi.mock("./actions", () => ({
  updateBoardSettings: (...args: unknown[]) => updateBoardSettings(...args),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const playSound = vi.fn(async (_soundId?: string) => true);
const unlockAudio = vi.fn();
const requestNotifyPermission = vi.fn(async () => "granted");
const isNotifySupported = vi.fn(() => true);
const notifyPermission = vi.fn((): string | null => "granted");
vi.mock("@/lib/order-alerts", () => ({
  playSound: (id?: string) => playSound(id),
  unlockAudio: () => unlockAudio(),
  requestNotifyPermission: () => requestNotifyPermission(),
  isNotifySupported: () => isNotifySupported(),
  notifyPermission: () => notifyPermission(),
}));

import { SettingsForm } from "./settings-form";
import { UNSAVED_CHANGES_MESSAGE } from "@/hooks/leave-message";
import type { BoardSettings } from "@/lib/types";

const DEFAULTS: BoardSettings = {
  aging_min: 5,
  overdue_min: 10,
  sound_id: "chime",
  desktop_notify: false,
  undo_seconds: 4,
  daily_order_number_reset: false,
  show_wait_estimate: true,
  default_prep_minutes: null,
  ready_auto_clear_min: 3,
  pending_expire_min: 30,
  customer_telegram_notify_enabled: true,
  show_unpaid_border: true,
  show_ready_column: false,
  show_customer_name_on_display: false,
};

const PREP_ESTIMATE = { avgMinutes: null, sampleCount: 0, minSample: 10 };

beforeEach(() => {
  vi.clearAllMocks();
  updateBoardSettings.mockReset();
  playSound.mockClear();
  unlockAudio.mockClear();
  requestNotifyPermission.mockClear();
  notifyPermission.mockReturnValue("granted");
  isNotifySupported.mockReturnValue(true);
});

describe("SettingsForm hints", () => {
  it("opens a hint on a tap, since the form is used on touch screens", async () => {
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    expect(
      screen.queryByText(/before its ticket turns amber/i),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "About the amber threshold" }),
    );

    expect(
      await screen.findByText(/before its ticket turns amber/i),
    ).toBeInTheDocument();
  });

  it("gives every hint its own name", () => {
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    const names = screen
      .getAllByRole("button", { name: /^About / })
      .map((b) => b.getAttribute("aria-label"));
    expect(names).toHaveLength(10);
    expect(new Set(names).size).toBe(10);
  });
});

describe("SettingsForm thresholds", () => {
  it("reports a timing transport rejection and leaves values available for retry", async () => {
    updateBoardSettings
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);
    const aging = screen.getByLabelText(/turn amber after/i);
    await user.clear(aging);
    await user.type(aging, "3");
    const save = screen.getByRole("button", { name: /save timing/i });
    await user.click(save);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Could not save timing settings. Please try again.",
      ),
    );
    expect(aging).toHaveValue(3);
    expect(save).toBeEnabled();
    await user.click(save);
    await waitFor(() => expect(updateBoardSettings).toHaveBeenCalledTimes(2));
  });
  it("rejects overdue <= aging without calling the action", async () => {
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    const overdue = screen.getByLabelText(/turn red after/i);
    await user.clear(overdue);
    await user.type(overdue, "3");
    await user.click(screen.getByRole("button", { name: /save timing/i }));

    expect(
      screen.getByText(/overdue must be later than amber/i),
    ).toBeInTheDocument();
    expect(updateBoardSettings).not.toHaveBeenCalled();
  });

  it("saves valid thresholds", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    const aging = screen.getByLabelText(/turn amber after/i);
    await user.clear(aging);
    await user.type(aging, "3");
    await user.click(screen.getByRole("button", { name: /save timing/i }));

    expect(updateBoardSettings).toHaveBeenCalledWith(
      expect.objectContaining({ aging_min: 3, overdue_min: 10 }),
    );
    expect(Object.keys(updateBoardSettings.mock.calls[0][0]).sort()).toEqual([
      "aging_min",
      "overdue_min",
      "pending_expire_min",
      "ready_auto_clear_min",
    ]);
  });

  it("has no undo window field and leaves the stored value alone", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    expect(screen.queryByLabelText(/undo window/i)).toBeNull();
    const aging = screen.getByLabelText(/turn amber after/i);
    await user.clear(aging);
    await user.type(aging, "3");
    await user.click(screen.getByRole("button", { name: /save timing/i }));

    expect(updateBoardSettings.mock.calls[0][0]).not.toHaveProperty(
      "undo_seconds",
    );
  });

  it.each([
    ["timing", /turn amber after/i],
    ["backup time", /backup prep time/i],
  ])("asks before leaving with an unsaved %s field", async (_, label) => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();
    render(
      <>
        <a href="/dashboard">Board</a>
        <SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />
      </>,
    );
    const link = screen.getByRole("link", { name: "Board" });
    expect(fireEvent.click(link)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(label), "3");

    expect(fireEvent.click(link)).toBe(false);
    expect(confirm).toHaveBeenCalledWith(UNSAVED_CHANGES_MESSAGE);
    confirm.mockRestore();
  });

  it("does not ask before leaving once a save has landed", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();
    const page = (initial: BoardSettings) => (
      <>
        <a href="/dashboard">Board</a>
        <SettingsForm initial={initial} prepEstimate={PREP_ESTIMATE} />
      </>
    );
    const { rerender } = render(page(DEFAULTS));
    const aging = screen.getByLabelText(/turn amber after/i);
    await user.clear(aging);
    await user.type(aging, "07");
    await user.click(screen.getByRole("button", { name: /save timing/i }));
    // What router.refresh() brings back after the save.
    rerender(page({ ...DEFAULTS, aging_min: 7 }));

    expect(fireEvent.click(screen.getByRole("link", { name: "Board" }))).toBe(
      true,
    );
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it("saves a blank unaccepted-order expiry as null (off)", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);
    const user = userEvent.setup();
    const input = screen.getByLabelText(/cancel unaccepted orders after/i);
    expect(input).toHaveValue(30);
    await user.clear(input);
    await user.click(screen.getByRole("button", { name: /save timing/i }));
    expect(updateBoardSettings).toHaveBeenCalledWith(
      expect.objectContaining({ pending_expire_min: null }),
    );
  });

  it("rejects an unaccepted-order expiry below 5 minutes", async () => {
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);
    const user = userEvent.setup();
    const input = screen.getByLabelText(/cancel unaccepted orders after/i);
    await user.clear(input);
    await user.type(input, "2");
    await user.click(screen.getByRole("button", { name: /save timing/i }));
    expect(updateBoardSettings).not.toHaveBeenCalled();
  });

  it("saves a changed ready-auto-clear minutes value", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);
    const user = userEvent.setup();
    const input = screen.getByLabelText(/auto-clear after/i);
    await user.clear(input);
    await user.type(input, "5");
    await user.click(screen.getByRole("button", { name: /save timing/i }));
    expect(updateBoardSettings).toHaveBeenCalledWith(
      expect.objectContaining({ ready_auto_clear_min: 5 }),
    );
  });
});

describe("SettingsForm customer notify toggle", () => {
  it("sits in the Notifications card, defaults checked, and saves the moment it is flipped", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    const toggle = screen.getByRole("switch", {
      name: /notify customers on telegram when their order is ready/i,
    });
    expect(toggle).toBeChecked();
    expect(toggle.closest("section")).toHaveTextContent(/^Notifications/);

    await user.click(toggle);

    await waitFor(() =>
      expect(updateBoardSettings).toHaveBeenCalledWith({
        customer_telegram_notify_enabled: false,
      }),
    );
  });

  it("is not part of Board timing", () => {
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);
    const timing = screen
      .getByRole("button", { name: /save timing/i })
      .closest("section");
    expect(timing).not.toHaveTextContent(/telegram/i);
  });

  it("flips back and says so when the save is refused", async () => {
    updateBoardSettings.mockResolvedValue({
      success: false,
      error: "Could not save settings",
    });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    const toggle = screen.getByRole("switch", {
      name: /notify customers on telegram when their order is ready/i,
    });
    await user.click(toggle);

    await waitFor(() => expect(toggle).toBeChecked());
    expect(toast.error).toHaveBeenCalledWith("Could not save settings");
  });

  it("defaults to checked for a legacy vendor row that predates this key", () => {
    const { customer_telegram_notify_enabled: _omit, ...legacyRest } = DEFAULTS;
    const legacyInitial = legacyRest as unknown as BoardSettings;
    render(
      <SettingsForm initial={legacyInitial} prepEstimate={PREP_ESTIMATE} />,
    );

    expect(
      screen.getByRole("switch", {
        name: /notify customers on telegram when their order is ready/i,
      }),
    ).toBeChecked();
  });
});

describe("SettingsForm unpaid border toggle", () => {
  it("sits in the Board display card, defaults checked and saves the moment it is flipped", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    const toggle = screen.getByRole("switch", {
      name: /highlight unpaid orders/i,
    });
    expect(toggle).toBeChecked();
    const card = toggle.closest("section");
    expect(card).toHaveTextContent(/^Board display/);
    expect(card).not.toHaveTextContent(/board timing/i);

    await user.click(toggle);

    await waitFor(() =>
      expect(updateBoardSettings).toHaveBeenCalledWith({
        show_unpaid_border: false,
      }),
    );
  });

  it("loads the stored off value", () => {
    render(
      <SettingsForm
        initial={{ ...DEFAULTS, show_unpaid_border: false }}
        prepEstimate={PREP_ESTIMATE}
      />,
    );
    expect(
      screen.getByRole("switch", { name: /highlight unpaid orders/i }),
    ).not.toBeChecked();
  });

  it("defaults to checked for a legacy vendor row without the key", () => {
    const { show_unpaid_border: _omit, ...legacyRest } = DEFAULTS;
    render(
      <SettingsForm
        initial={legacyRest as unknown as BoardSettings}
        prepEstimate={PREP_ESTIMATE}
      />,
    );
    expect(
      screen.getByRole("switch", { name: /highlight unpaid orders/i }),
    ).toBeChecked();
  });

  it("flips back when the save is refused", async () => {
    updateBoardSettings.mockResolvedValue({ success: false, error: "No" });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);
    const toggle = screen.getByRole("switch", {
      name: /highlight unpaid orders/i,
    });
    await user.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
  });
});

describe("SettingsForm customer order screen helper lines", () => {
  it("explains each setting under its label and nests backup prep under the estimate", () => {
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);
    const card = screen
      .getByText("Customer order screen")
      .closest("section") as HTMLElement;
    expect(card).toHaveTextContent(/start again each day, instead of 0847/i);
    expect(card).toHaveTextContent(/how many minutes until their order/i);
    expect(card).toHaveTextContent(/until you have 10 finished orders/i);
    const prep = screen.getByLabelText(/backup prep time/i);
    const nest = prep.closest("div.border-l-2");
    expect(nest).not.toBeNull();
    expect(nest).not.toContainElement(
      screen.getByRole("switch", { name: /wait-time estimate/i }),
    );
  });
});

describe("SettingsForm self-checkout pickup", () => {
  it("is set per booth now, so Board settings has no switch for it", () => {
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);
    expect(
      screen.queryByRole("switch", { name: /self-checkout pickup/i }),
    ).not.toBeInTheDocument();
  });
});

describe("SettingsForm sound", () => {
  it("restores the saved selection after a transport failure so the same preset can be retried", async () => {
    updateBoardSettings
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);
    await user.click(screen.getByRole("radio", { name: "Bell" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Could not save your sound. Please try again.",
      ),
    );
    expect(screen.getByRole("radio", { name: "Chime" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Bell" }));
    await waitFor(() => expect(updateBoardSettings).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("radio", { name: "Bell" })).toBeChecked();
  });
  it("selecting a preset previews it and saves immediately", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    await user.click(screen.getByRole("radio", { name: "Bell" }));
    expect(playSound).toHaveBeenCalledWith("bell");
    expect(updateBoardSettings).toHaveBeenCalledWith({ sound_id: "bell" });
  });
});

describe("SettingsForm desktop notifications", () => {
  it("keeps the last saved toggle after transport failure so retry enables rather than disables it", async () => {
    updateBoardSettings
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);
    const toggle = screen.getByRole("switch", {
      name: "Desktop notifications",
    });
    await user.click(toggle);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Could not update notifications. Please try again.",
      ),
    );
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
    expect(updateBoardSettings.mock.calls.map((call) => call[0])).toEqual([
      { desktop_notify: true },
      { desktop_notify: true },
    ]);
  });
  it("turning on requests permission then saves", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    await user.click(
      screen.getByRole("switch", { name: /desktop notifications/i }),
    );
    expect(requestNotifyPermission).toHaveBeenCalled();
    expect(updateBoardSettings).toHaveBeenCalledWith({ desktop_notify: true });
  });

  it("reverts and shows an error when permission is denied", async () => {
    requestNotifyPermission.mockResolvedValueOnce("denied");
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    await user.click(
      screen.getByRole("switch", { name: /desktop notifications/i }),
    );
    expect(updateBoardSettings).not.toHaveBeenCalled();
    expect(
      screen.getByRole("switch", { name: /desktop notifications/i }),
    ).not.toBeChecked();
    expect(toast.error).toHaveBeenCalledWith(
      "Notifications blocked. Enable them for this site in your browser settings, then try again.",
    );
  });

  it("offers an in-browser enable button when already on but not granted, without touching the account setting", async () => {
    notifyPermission.mockReturnValue("default");
    requestNotifyPermission.mockResolvedValueOnce("granted");
    const user = userEvent.setup();
    render(
      <SettingsForm
        initial={{ ...DEFAULTS, desktop_notify: true }}
        prepEstimate={PREP_ESTIMATE}
      />,
    );

    expect(
      screen.getByText(/not allowed in this browser yet/i),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /enable in this browser/i }),
    );

    expect(requestNotifyPermission).toHaveBeenCalled();
    expect(updateBoardSettings).not.toHaveBeenCalled();
    expect(
      screen.queryByText(/not allowed in this browser yet/i),
    ).not.toBeInTheDocument();
  });

  it("shows on, in a warning colour, when on for the account but not allowed on this device", () => {
    notifyPermission.mockReturnValue("default");
    render(
      <SettingsForm
        initial={{ ...DEFAULTS, desktop_notify: true }}
        prepEstimate={PREP_ESTIMATE}
      />,
    );

    const toggle = screen.getByRole("switch", {
      name: "Desktop notifications",
    });
    expect(toggle).toBeChecked();
    const status = screen.getByText("On, but not on this device");
    expect(status).toHaveClass("text-warning");
    expect(screen.queryByText(/^On$/)).not.toBeInTheDocument();
  });

  it("shows a plain on once this device has allowed notifications", () => {
    render(
      <SettingsForm
        initial={{ ...DEFAULTS, desktop_notify: true }}
        prepEstimate={PREP_ESTIMATE}
      />,
    );
    expect(screen.getByText(/^On$/)).toHaveClass("text-success");
    expect(
      screen.queryByText("On, but not on this device"),
    ).not.toBeInTheDocument();
  });

  it("hydrates cleanly when the browser's answer differs from the server's", async () => {
    const form = (
      <SettingsForm
        initial={{ ...DEFAULTS, desktop_notify: true }}
        prepEstimate={PREP_ESTIMATE}
      />
    );
    isNotifySupported.mockReturnValue(false);
    notifyPermission.mockReturnValue(null);
    const container = document.createElement("div");
    container.innerHTML = renderToString(form);
    document.body.appendChild(container);

    isNotifySupported.mockReturnValue(true);
    notifyPermission.mockReturnValue("default");
    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(container, form, { onRecoverableError }),
    );

    try {
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(
        within(container).getByText(/not allowed in this browser yet/i),
      ).toBeInTheDocument();
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

describe("SettingsForm customer order screen", () => {
  it("saves the daily order-number reset toggle", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    await user.click(
      screen.getByRole("switch", {
        name: /show a simple daily order number instead of the permanent one/i,
      }),
    );

    await waitFor(() =>
      expect(updateBoardSettings).toHaveBeenCalledWith({
        daily_order_number_reset: true,
      }),
    );
  });

  it("saves the show-wait-estimate toggle and disables the backup-prep input while it's off", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    const toggle = screen.getByRole("switch", {
      name: /show a wait-time estimate to customers/i,
    });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(screen.getByLabelText(/backup prep time/i)).toBeDisabled();

    await waitFor(() =>
      expect(updateBoardSettings).toHaveBeenCalledWith({
        show_wait_estimate: false,
      }),
    );
  });

  it("saves a configured backup prep time", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    const prepMin = screen.getByLabelText(/backup prep time/i);
    await user.type(prepMin, "8");
    await user.click(screen.getByRole("button", { name: /save backup time/i }));

    expect(updateBoardSettings).toHaveBeenCalledWith(
      expect.objectContaining({ default_prep_minutes: 8 }),
    );
  });

  it("saves null when the backup prep time is cleared", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    render(
      <SettingsForm
        initial={{ ...DEFAULTS, default_prep_minutes: 8 }}
        prepEstimate={PREP_ESTIMATE}
      />,
    );

    const prepMin = screen.getByLabelText(/backup prep time/i);
    await user.clear(prepMin);
    await user.click(screen.getByRole("button", { name: /save backup time/i }));

    expect(updateBoardSettings).toHaveBeenCalledWith(
      expect.objectContaining({ default_prep_minutes: null }),
    );
  });

  it("rejects a backup prep time outside 1-60min without calling the action", async () => {
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    const prepMin = screen.getByLabelText(/backup prep time/i);
    await user.type(prepMin, "90");
    await user.click(screen.getByRole("button", { name: /save backup time/i }));

    expect(updateBoardSettings).not.toHaveBeenCalled();
  });

  it("shows a not-enough-history disclaimer naming the queue-position fallback when no backup is set", () => {
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    expect(
      screen.getByText(/not enough recent order history yet/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/their queue position/i)).toBeInTheDocument();
  });

  it("names the backup number in the disclaimer once one is set", () => {
    render(
      <SettingsForm
        initial={{ ...DEFAULTS, default_prep_minutes: 8 }}
        prepEstimate={PREP_ESTIMATE}
      />,
    );

    expect(screen.getByText(/this backup number/i)).toBeInTheDocument();
  });

  it("shows the live estimate instead of the disclaimer once enough history exists", () => {
    render(
      <SettingsForm
        initial={DEFAULTS}
        prepEstimate={{ avgMinutes: 4, sampleCount: 20, minSample: 10 }}
      />,
    );

    expect(screen.getByText(/live right now/i)).toBeInTheDocument();
    expect(
      screen.queryByText(/not enough recent order history yet/i),
    ).not.toBeInTheDocument();
  });
});

describe("SettingsForm Ready column toggle", () => {
  it("defaults off, shares the Board display card and saves when flipped", async () => {
    updateBoardSettings.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);

    const toggle = screen.getByRole("switch", { name: /show a ready column/i });
    expect(toggle).not.toBeChecked();
    expect(toggle.closest("section")).toHaveTextContent(
      /highlight unpaid orders/i,
    );

    await user.click(toggle);

    await waitFor(() =>
      expect(updateBoardSettings).toHaveBeenCalledWith({
        show_ready_column: true,
      }),
    );
  });

  it("reads a legacy row without the key as off", () => {
    const { show_ready_column: _omit, ...legacyRest } = DEFAULTS;
    render(
      <SettingsForm
        initial={legacyRest as unknown as BoardSettings}
        prepEstimate={PREP_ESTIMATE}
      />,
    );
    expect(
      screen.getByRole("switch", { name: /show a ready column/i }),
    ).not.toBeChecked();
  });

  it("folds the two blues into the unpaid toggle help instead of a legend", () => {
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);
    expect(screen.queryByRole("list", { name: /colour key/i })).toBeNull();
    const toggle = screen.getByRole("switch", {
      name: /highlight unpaid orders/i,
    });
    const row = toggle.parentElement as HTMLElement;
    expect(row).toHaveTextContent(/blue border.*not paid yet/i);
    expect(row).toHaveTextContent(/blue background.*customer says they paid/i);
    expect(
      screen.getByRole("button", { name: /about highlight unpaid orders/i }),
    ).toBeInTheDocument();
  });

  it("places sections by the column rule", () => {
    render(<SettingsForm initial={DEFAULTS} prepEstimate={PREP_ESTIMATE} />);
    const columns = (
      screen.getByText(/^board timing$/i).closest("section")?.parentElement
        ?.parentElement as HTMLElement
    ).children;
    const columnOf = (name: RegExp) =>
      Array.from(columns).findIndex((col) =>
        within(col as HTMLElement).queryByText(name),
      ) + 1;
    expect(columnOf(/^board timing$/i)).toBe(1);
    expect(columnOf(/^board display$/i)).toBe(1);
    expect(columnOf(/^order card style$/i)).toBe(1);
    expect(columnOf(/^new-order sound$/i)).toBe(2);
    expect(columnOf(/^notifications$/i)).toBe(2);
    expect(columnOf(/^customer order screen$/i)).toBe(2);
  });
});
