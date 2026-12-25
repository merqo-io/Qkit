"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Hourglass, Volume2 } from "lucide-react";
import {
  Button,
  cn,
  Input,
  Label,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
} from "@merqo/ui/primitives";

import { Section } from "@/components/widgets/ticket-section";
import {
  InfoTooltip,
  TwoColumnSections,
  FORM_ERROR_CLASS,
  FORM_LABEL_CLASS,
  useLeaveGuard,
} from "@merqo/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { UNSAVED_CHANGES_MESSAGE } from "@/hooks/leave-message";
import { boardSettingsSchema } from "@/lib/schemas";
import { playSound, unlockAudio } from "@/lib/order-alerts";

import type { CardTheme } from "@/lib/card-theme";
import type { BoardSettings, SoundId } from "@/lib/types";
import { updateBoardSettings } from "./actions";
import { BackupPrepHelpText, type PrepEstimate } from "./backup-prep-help-text";
import { BoardTimingSection } from "./board-timing-section";
import {
  DesktopNotifySection,
  useDesktopNotifySection,
} from "./desktop-notify-section";
import { BoardDisplaySection } from "./board-display-section";
import { CardThemeSection } from "./card-theme-section";
import { saveBoardSettingsSection } from "./save-board-settings-section";

const SOUND_OPTIONS: { id: SoundId; label: string }[] = [
  { id: "chime", label: "Chime" },
  { id: "bell", label: "Bell" },
  { id: "ding", label: "Ding" },
  { id: "horn", label: "Horn" },
  { id: "triple", label: "Triple beep" },
  { id: "pager", label: "Pager" },
  { id: "queue_call", label: "Queue call" },
  { id: "alarm", label: "Alarm" },
  { id: "none", label: "Off" },
];

// Compares values, not text, so "05" stored as 5 does not read as unsaved.
// A blank field means off, which is not the same as 0.
function sameNumber(typed: string, stored: number | null): boolean {
  if (typed.trim() === "") return stored === null;
  return Number(typed) === stored;
}

export function SettingsForm({
  initial,
  prepEstimate,
  cardTheme = "clean",
  cardThemesEntitled = false,
}: {
  initial: BoardSettings;
  prepEstimate: PrepEstimate;
  cardTheme?: CardTheme;
  cardThemesEntitled?: boolean;
}) {
  const router = useRouter();
  const [agingMin, setAgingMin] = useState(String(initial.aging_min));
  const [overdueMin, setOverdueMin] = useState(String(initial.overdue_min));
  const [readyAutoClearMin, setReadyAutoClearMin] = useState(
    initial.ready_auto_clear_min !== null &&
      initial.ready_auto_clear_min !== undefined
      ? String(initial.ready_auto_clear_min)
      : "",
  );
  const [pendingExpireMin, setPendingExpireMin] = useState(
    initial.pending_expire_min === null
      ? ""
      : String(initial.pending_expire_min ?? 30),
  );
  // ?? true, not just the type's own default: a legacy vendor row (one that
  // predates this key) reads back with the field genuinely absent at
  // runtime even though BoardSettings says it's required — see
  // boardSettingsSchema's own `.default(true)` for the same backward-compat
  // rationale one layer down.
  const [customerNotify, setCustomerNotify] = useState(
    initial.customer_telegram_notify_enabled ?? true,
  );
  const [showUnpaidBorder, setShowUnpaidBorder] = useState(
    initial.show_unpaid_border ?? true,
  );
  const [showReadyColumn, setShowReadyColumn] = useState(
    initial.show_ready_column ?? false,
  );
  const [showNameOnDisplay, setShowNameOnDisplay] = useState(
    initial.show_customer_name_on_display ?? false,
  );
  const [thresholdError, setThresholdError] = useState<string | null>(null);
  const { pending: savingThresholds, run: runThresholds } = useAsyncAction(
    "Could not save timing settings. Please try again.",
  );

  const [soundId, setSoundId] = useState<SoundId>(initial.sound_id);
  const { pending: savingSound, run: runSound } = useAsyncAction(
    "Could not save your sound. Please try again.",
  );

  const {
    desktopNotify,
    permission,
    onClient,
    savingNotify,
    toggleDesktopNotify,
    enableInBrowser,
  } = useDesktopNotifySection(initial.desktop_notify, router);

  const [dailyReset, setDailyReset] = useState(
    initial.daily_order_number_reset,
  );
  const [showWaitEstimate, setShowWaitEstimate] = useState(
    initial.show_wait_estimate,
  );
  const [defaultPrepMin, setDefaultPrepMin] = useState(
    initial.default_prep_minutes !== null &&
      initial.default_prep_minutes !== undefined
      ? String(initial.default_prep_minutes)
      : "",
  );
  const [displayError, setDisplayError] = useState<string | null>(null);
  const { pending: savingDisplay, run: runDisplay } = useAsyncAction(
    "Could not save the customer screen settings. Please try again.",
  );

  const { pending: savingSwitch, run: runSwitch } = useAsyncAction(
    "Could not save that setting. Please try again.",
  );

  // A switch saves the moment it is flipped, as the sound and the desktop
  // notification choices already do: it has no half-typed state to protect,
  // and a switch that silently waits for a button further down the card reads
  // as saved when it is not. The number fields keep their Save button.
  function saveSwitch(
    key:
      | "customer_telegram_notify_enabled"
      | "daily_order_number_reset"
      | "show_customer_name_on_display"
      | "show_ready_column"
      | "show_unpaid_border"
      | "show_wait_estimate",
    value: boolean,
    set: (value: boolean) => void,
  ) {
    set(value);
    return runSwitch(async () => {
      try {
        const res = await updateBoardSettings({ [key]: value });
        if (!res.success) {
          set(!value);
          toast.error(res.error);
          return;
        }
        toast.success("Saved");
        router.refresh();
      } catch (error) {
        set(!value);
        throw error;
      }
    });
  }

  // Validate local values together; each save sends only its section's fields.
  function currentSettings() {
    return {
      aging_min: Number(agingMin),
      overdue_min: Number(overdueMin),
      sound_id: soundId,
      desktop_notify: desktopNotify,
      // No field and never sent; here only because the schema asks for it.
      undo_seconds: initial.undo_seconds,
      daily_order_number_reset: dailyReset,
      show_wait_estimate: showWaitEstimate,
      default_prep_minutes:
        defaultPrepMin.trim() === "" ? null : Number(defaultPrepMin),
      ready_auto_clear_min:
        readyAutoClearMin.trim() === "" ? null : Number(readyAutoClearMin),
      pending_expire_min:
        pendingExpireMin.trim() === "" ? null : Number(pendingExpireMin),
      customer_telegram_notify_enabled: customerNotify,
      show_unpaid_border: showUnpaidBorder,
      show_ready_column: showReadyColumn,
      show_customer_name_on_display: showNameOnDisplay,
    };
  }

  function saveThresholds() {
    return saveBoardSettingsSection({
      parsed: boardSettingsSchema.safeParse(currentSettings()),
      setError: setThresholdError,
      fallbackErrorMessage: "Check the thresholds",
      run: runThresholds,
      successMessage: "Timing saved",
      router,
      keys: [
        "aging_min",
        "overdue_min",
        "ready_auto_clear_min",
        "pending_expire_min",
      ],
    });
  }

  function chooseSound(id: SoundId) {
    const previous = soundId;
    setSoundId(id);
    // Play it right on click — a separate "switch, then press Preview" step
    // is one tap too many just to hear what you picked.
    unlockAudio();
    void playSound(id);
    return runSound(async () => {
      try {
        const res = await updateBoardSettings({
          sound_id: id,
        });
        if (!res.success) {
          setSoundId(previous);
          toast.error(res.error);
          return;
        }
        router.refresh();
      } catch (error) {
        setSoundId(previous);
        throw error;
      }
    });
  }

  function saveDisplay() {
    return saveBoardSettingsSection({
      parsed: boardSettingsSchema.safeParse(currentSettings()),
      setError: setDisplayError,
      fallbackErrorMessage: "Check the wait estimate",
      run: runDisplay,
      successMessage: "Backup time saved",
      router,
      keys: ["default_prep_minutes"],
    });
  }

  const thresholdsUnchanged =
    sameNumber(agingMin, initial.aging_min) &&
    sameNumber(overdueMin, initial.overdue_min) &&
    sameNumber(readyAutoClearMin, initial.ready_auto_clear_min ?? null) &&
    sameNumber(
      pendingExpireMin,
      initial.pending_expire_min === null
        ? null
        : (initial.pending_expire_min ?? 30),
    );

  const displayUnchanged = sameNumber(
    defaultPrepMin,
    initial.default_prep_minutes ?? null,
  );

  useLeaveGuard(
    !thresholdsUnchanged || !displayUnchanged,
    UNSAVED_CHANGES_MESSAGE,
  );

  // Column rule: column one is the board itself (timing, display, card
  // style); column two is alerts and customer-facing settings (sound,
  // notifications, customer screen). Heights land within one card of each
  // other on desktop; keep that balance when adding a section.
  //
  // Two independent stacks, not a CSS grid: a grid's row tracks size to
  // the tallest cell in that row, so once "Board timing" (col 1, three
  // inputs) outgrew "New-order sound" (col 2, one row of buttons), row 2
  // started late in BOTH columns — a gap over "Customer order screen"
  // that had nothing to do with its own content. Each column stacking
  // its own two sections avoids that row-sync entirely.
  return (
    <TwoColumnSections
      columnOne={
        <>
          <BoardTimingSection
            agingMin={agingMin}
            onAgingMinChange={setAgingMin}
            overdueMin={overdueMin}
            onOverdueMinChange={setOverdueMin}
            readyAutoClearMin={readyAutoClearMin}
            onReadyAutoClearMinChange={setReadyAutoClearMin}
            pendingExpireMin={pendingExpireMin}
            onPendingExpireMinChange={setPendingExpireMin}
            error={thresholdError}
            saving={savingThresholds}
            unchanged={thresholdsUnchanged}
            onSave={saveThresholds}
          />

          <BoardDisplaySection
            showReadyColumn={showReadyColumn}
            onShowReadyColumnChange={(checked) =>
              saveSwitch("show_ready_column", checked, setShowReadyColumn)
            }
            showUnpaidBorder={showUnpaidBorder}
            onShowUnpaidBorderChange={(checked) =>
              saveSwitch("show_unpaid_border", checked, setShowUnpaidBorder)
            }
            showNameOnDisplay={showNameOnDisplay}
            onShowNameOnDisplayChange={(checked) =>
              saveSwitch(
                "show_customer_name_on_display",
                checked,
                setShowNameOnDisplay,
              )
            }
            saving={savingSwitch}
          />

          <CardThemeSection initial={cardTheme} entitled={cardThemesEntitled} />
        </>
      }
      columnTwo={
        <>
          <Section
            icon={<Volume2 className="size-5" />}
            title="New-order sound"
            description="Plays when an order lands while this tab is open."
          >
            <ToggleGroup
              type="single"
              value={soundId}
              onValueChange={(v) => v && chooseSound(v as SoundId)}
              disabled={savingSound}
              spacing={2}
              aria-label="New-order sound"
              className="grid grid-cols-3"
            >
              {SOUND_OPTIONS.map((opt) => (
                <ToggleGroupItem
                  key={opt.id}
                  value={opt.id}
                  className={cn(
                    "rounded-lg border border-border px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/5 [@media(pointer:coarse)]:min-h-11",
                    "data-[state=on]:border-primary data-[state=on]:bg-primary/10 data-[state=on]:text-primary",
                  )}
                >
                  {opt.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Section>

          <DesktopNotifySection
            desktopNotify={desktopNotify}
            permission={permission}
            onClient={onClient}
            savingNotify={savingNotify}
            toggleDesktopNotify={toggleDesktopNotify}
            enableInBrowser={enableInBrowser}
          >
            <div className="flex items-center gap-3 border-t border-border pt-4">
              <Switch
                checked={customerNotify}
                onCheckedChange={(checked) =>
                  saveSwitch(
                    "customer_telegram_notify_enabled",
                    checked,
                    setCustomerNotify,
                  )
                }
                disabled={savingSwitch}
                aria-label="Notify customers on Telegram when their order is ready"
              />
              <span className="flex items-center gap-1.5 text-sm font-medium">
                Notify customers on Telegram when their order is ready
                <InfoTooltip
                  content="Fires the same Telegram ping a customer opted into on the order-status page. Turning this off doesn't touch their connection, it just stops this booth from using it."
                  ariaLabel="About notifying customers on Telegram"
                  trigger="tap"
                />
              </span>
            </div>
          </DesktopNotifySection>

          <Section
            icon={<Hourglass className="size-5" />}
            title="Customer order screen"
            description="What customers see after ordering: the order number they get and whether they see a wait time."
          >
            <div className="flex items-start gap-3">
              <Switch
                checked={dailyReset}
                onCheckedChange={(checked) =>
                  saveSwitch("daily_order_number_reset", checked, setDailyReset)
                }
                disabled={savingSwitch}
                aria-label="Show a simple daily order number instead of the permanent one"
                className="mt-0.5"
              />
              <div className="space-y-0.5">
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  Simple daily order number
                  <InfoTooltip
                    content="On: customers and staff see short numbers (001, 002, 003) that start again from 001 every day at midnight Singapore time, and whenever you tap Start new service. Off: they see the long permanent number that never starts over (for example 0847). Receipts, records and reports always keep the permanent number underneath, so nothing is lost either way."
                    ariaLabel="About daily order numbers"
                    trigger="tap"
                  />
                </span>
                <p className="text-xs text-muted-foreground">
                  Short numbers like 003 that start again each day, instead of
                  0847.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Switch
                checked={showWaitEstimate}
                onCheckedChange={(checked) =>
                  saveSwitch("show_wait_estimate", checked, setShowWaitEstimate)
                }
                disabled={savingSwitch}
                aria-label="Show a wait-time estimate to customers"
                className="mt-0.5"
              />
              <div className="space-y-0.5">
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  Show wait-time estimate
                  <InfoTooltip
                    content={`On: customers see a minutes guess such as "about 8 min", worked out from how long your recent orders took (the typical time of your last 20 finished orders) times the orders ahead of them. Off: they only see their place in the queue ("2 orders ahead of you"), never a time. The queue position itself is always shown.`}
                    ariaLabel="About the wait estimate"
                    trigger="tap"
                  />
                </span>
                <p className="text-xs text-muted-foreground">
                  Tells customers roughly how many minutes until their order is
                  ready.
                </p>
              </div>
            </div>

            <div
              className={cn(
                "ml-5 space-y-2 border-l-2 border-border pl-4",
                !showWaitEstimate && "opacity-50",
              )}
            >
              <div className="flex items-center gap-1.5">
                <Label htmlFor="default-prep-min" className={FORM_LABEL_CLASS}>
                  Backup prep time
                </Label>
                <InfoTooltip
                  content="Only used while the estimate above has too little to go on: QKit needs at least 10 finished orders (out of your last 20, ignoring cancelled ones and any that took over an hour) before it trusts your own times. Until then it multiplies this number by the orders ahead of the customer. Once your own orders are enough, this number is no longer used. Leave blank to show only the queue position until then."
                  ariaLabel="About the fallback estimate"
                  trigger="tap"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Minutes per order to assume until you have 10 finished orders.
                With 3 orders ahead and 5 min, customers see about 15 min.
              </p>
              <div className="flex items-center gap-2">
                <Input
                  id="default-prep-min"
                  type="number"
                  min={1}
                  max={60}
                  placeholder="Not set"
                  value={defaultPrepMin}
                  onChange={(e) => setDefaultPrepMin(e.target.value)}
                  disabled={!showWaitEstimate}
                  className="h-11 w-28 rounded-xl"
                  aria-invalid={!!displayError}
                  aria-describedby={displayError ? "display-error" : undefined}
                />
                <span className="text-sm text-muted-foreground">
                  min per order
                </span>
              </div>
              <BackupPrepHelpText
                showWaitEstimate={showWaitEstimate}
                prepEstimate={prepEstimate}
                defaultPrepMin={defaultPrepMin}
              />
            </div>

            {displayError && (
              <p id="display-error" className={FORM_ERROR_CLASS}>
                {displayError}
              </p>
            )}
            <div className="flex justify-end">
              <Button
                type="button"
                onClick={saveDisplay}
                disabled={savingDisplay || displayUnchanged}
                className="h-10 rounded-xl font-semibold"
              >
                {savingDisplay ? "Saving…" : "Save backup time"}
              </Button>
            </div>
          </Section>
        </>
      }
    />
  );
}
