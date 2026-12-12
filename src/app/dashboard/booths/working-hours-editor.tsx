"use client";

import { useId, useState } from "react";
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
  formatDayRange,
  formatTime12,
  formatWindow,
  groupWeek,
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

function TimeField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const empty = value === "";
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-foreground">
        {label}
      </label>
      <div className="relative">
        <Input
          id={id}
          type="time"
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`peer w-auto ${empty ? "text-transparent focus:text-foreground" : ""}`}
        />
        {empty && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted-foreground peer-focus:hidden"
          >
            No limit
          </span>
        )}
      </div>
    </div>
  );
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

  const [editing, setEditing] = useState(false);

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
    setEditing(true);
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

  const overnight = Boolean(dailyOpen && dailyClose && dailyClose < dailyOpen);

  return (
    <div className="space-y-3">
      {mode === "daily" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
            <TimeField
              label="Opens"
              value={dailyOpen}
              onChange={(v) => emitDaily(v, dailyClose)}
            />
            <TimeField
              label="Closes"
              value={dailyClose}
              onChange={(v) => emitDaily(dailyOpen, v)}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Leave blank to take orders anytime.
          </p>
          {overnight && (
            <p className="text-xs text-muted-foreground">
              Closes {formatTime12(dailyClose).toUpperCase()} the next day
            </p>
          )}
          <button
            type="button"
            className="inline-flex min-h-10 items-center text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:underline"
            onClick={goWeekly}
          >
            Set different hours per day
          </button>
        </div>
      )}
      {mode === "weekly" && !editing && (
        <div className="space-y-3">
          <ul className="space-y-1 text-sm">
            {groupWeek(days).map((group) => (
              <li
                key={group.from}
                className="grid grid-cols-[5rem_1fr] items-baseline gap-2"
              >
                <span className="font-medium">
                  {formatDayRange(group.from, group.to)}
                </span>
                <span
                  className={group.window ? undefined : "text-muted-foreground"}
                >
                  {formatWindow(group.window)}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-lg"
              aria-expanded={false}
              onClick={() => setEditing(true)}
            >
              Edit
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-lg"
              onClick={goDaily}
            >
              Use same hours every day
            </Button>
          </div>
        </div>
      )}
      {mode === "weekly" && editing && (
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
          <div className="mt-1 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-lg"
              aria-expanded={true}
              onClick={() => setEditing(false)}
            >
              Done
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-lg"
              onClick={goDaily}
            >
              Use same hours every day
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
