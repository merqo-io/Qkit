"use client";

import { useState } from "react";
import { Button, Checkbox, Input } from "@merqo/ui/primitives";

import { ProLock } from "@/components/widgets/pro-lock";
import type { Entitlement } from "@/lib/plan";
import type { WeekdayKey } from "@/lib/tz";
import type { BoothHours, DayWindow } from "@/lib/hours";
import {
  DEFAULT_WINDOW,
  dailyFromWeek,
  dailyHours,
  emptyWeek,
  uniformWeekWindow,
  weekFromDaily,
} from "@/lib/hours-editor";

const DAYS: { key: WeekdayKey; label: string; short: string }[] = [
  { key: "mon", label: "Monday", short: "Mon" },
  { key: "tue", label: "Tuesday", short: "Tue" },
  { key: "wed", label: "Wednesday", short: "Wed" },
  { key: "thu", label: "Thursday", short: "Thu" },
  { key: "fri", label: "Friday", short: "Fri" },
  { key: "sat", label: "Saturday", short: "Sat" },
  { key: "sun", label: "Sunday", short: "Sun" },
];

function initialState(value: BoothHours): {
  mode: "daily" | "weekly";
  open: string;
  close: string;
} {
  if (value?.mode === "daily") {
    return { mode: "daily", open: value.open, close: value.close };
  }
  const uniform = value ? uniformWeekWindow(value.days) : null;
  if (uniform) {
    return { mode: "daily", open: uniform.open, close: uniform.close };
  }
  return { mode: value?.mode ?? "daily", open: "", close: "" };
}

export function WorkingHoursEditor({
  value,
  onChange,
  entitlement,
}: {
  value: BoothHours;
  onChange: (hours: BoothHours) => void;
  entitlement: Entitlement;
}) {
  const initial = initialState(value);
  const [mode, setMode] = useState<"daily" | "weekly">(initial.mode);
  const [dailyOpen, setDailyOpen] = useState(initial.open);
  const [dailyClose, setDailyClose] = useState(initial.close);
  const [days, setDays] = useState<Record<WeekdayKey, DayWindow | null>>(
    value?.mode === "weekly" ? value.days : emptyWeek(),
  );

  // Scheduled auto-close needs Pro or an Event Pass. Free booths open/close with the Active
  // toggle only; show a locked card that nudges to the plan page. (After hooks
  // so hook order stays stable across renders.)
  if (!entitlement.autoCloseHours) {
    return (
      <div className="space-y-2">
        <ProLock feature="auto_close_hours" label="Pro" />
        <p className="text-xs text-muted-foreground">
          Scheduled hours are not on your plan. They stop orders automatically,
          so there is no need to pause the booth by hand.
        </p>
      </div>
    );
  }

  function emitDaily(open: string, close: string) {
    setDailyOpen(open);
    setDailyClose(close);
    onChange(dailyHours(open, close));
  }

  function emitWeek(next: Record<WeekdayKey, DayWindow | null>) {
    setDays(next);
    onChange({ mode: "weekly", days: next });
  }

  function goWeekly() {
    setMode("weekly");
    emitWeek(weekFromDaily(dailyOpen, dailyClose));
  }

  function goDaily() {
    setMode("daily");
    const { open, close } = dailyFromWeek(days, dailyOpen, dailyClose);
    emitDaily(open, close);
  }

  function setDay(key: WeekdayKey, win: DayWindow | null) {
    emitWeek({ ...days, [key]: win });
  }

  return (
    <div className="space-y-3">
      {mode === "daily" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Opens</span>
            <Input
              type="time"
              aria-label="Opens"
              value={dailyOpen}
              onChange={(e) => emitDaily(e.target.value, dailyClose)}
              className="w-auto"
            />
            <span className="text-muted-foreground">Closes</span>
            <Input
              type="time"
              aria-label="Closes"
              value={dailyClose}
              onChange={(e) => emitDaily(dailyOpen, e.target.value)}
              className="w-auto"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Leave blank for no time limit. Customers can&apos;t order outside
            these hours. Closing before opening means an overnight window.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-lg"
            onClick={goWeekly}
          >
            Set different hours per day
          </Button>
        </div>
      ) : (
        <div className="space-y-1.5">
          {DAYS.map(({ key, label, short }) => {
            const win = days[key];
            const open = win !== null && win !== undefined;
            return (
              <div key={key} className="flex flex-nowrap items-center gap-2">
                <label className="flex w-14 shrink-0 items-center gap-2 text-sm">
                  <Checkbox
                    aria-label={label}
                    checked={open}
                    onCheckedChange={(checked) =>
                      setDay(key, checked === true ? DEFAULT_WINDOW : null)
                    }
                  />
                  <span className="font-medium">{short}</span>
                </label>
                {open ? (
                  <div className="flex min-w-0 items-center gap-1.5 text-sm">
                    <Input
                      type="time"
                      aria-label={`${label} opens`}
                      value={win.open}
                      onChange={(e) =>
                        setDay(key, { open: e.target.value, close: win.close })
                      }
                      className="w-auto px-2"
                    />
                    <span className="text-muted-foreground">–</span>
                    <Input
                      type="time"
                      aria-label={`${label} closes`}
                      value={win.close}
                      onChange={(e) =>
                        setDay(key, { open: win.open, close: e.target.value })
                      }
                      className="w-auto px-2"
                    />
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">Closed</span>
                )}
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-1 rounded-lg"
            onClick={goDaily}
          >
            Use same hours every day
          </Button>
        </div>
      )}
    </div>
  );
}
