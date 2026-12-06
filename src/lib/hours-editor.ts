import type { WeekdayKey } from "@/lib/tz";
import type { BoothHours, DayWindow } from "@/lib/hours";

// Pure state transitions behind the working-hours editor. Kept out of the
// component so the daily<->weekly conversions are unit-testable without a DOM.

const WEEKDAY_KEYS: WeekdayKey[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
];

export const DEFAULT_WINDOW: DayWindow = { open: "09:00", close: "17:00" };

export function emptyWeek(): Record<WeekdayKey, DayWindow | null> {
  return {
    mon: null,
    tue: null,
    wed: null,
    thu: null,
    fri: null,
    sat: null,
    sun: null,
  };
}

/**
 * Daily window -> BoothHours. Both ends present = a real window; either blank
 * = no restriction (null) so a half-typed time never persists a bad window.
 */
export function dailyHours(open: string, close: string): BoothHours {
  return open && close ? { mode: "daily", open, close } : null;
}

/**
 * Switching daily -> weekly: prefill every day with the current daily window
 * (or DEFAULT_WINDOW when daily was blank) so the vendor tweaks, not restarts.
 */
export function weekFromDaily(
  open: string,
  close: string,
): Record<WeekdayKey, DayWindow | null> {
  const win: DayWindow = open && close ? { open, close } : DEFAULT_WINDOW;
  return WEEKDAY_KEYS.reduce(
    (acc, key) => {
      acc[key] = win;
      return acc;
    },
    {} as Record<WeekdayKey, DayWindow | null>,
  );
}

/**
 * Switching weekly -> daily: collapse to the first set day's window, falling
 * back to the prior daily values when every day was closed.
 */
export function dailyFromWeek(
  days: Record<WeekdayKey, DayWindow | null>,
  fallbackOpen: string,
  fallbackClose: string,
): { open: string; close: string } {
  const first = WEEKDAY_KEYS.map((k) => days[k]).find(Boolean) ?? null;
  return {
    open: first?.open ?? fallbackOpen,
    close: first?.close ?? fallbackClose,
  };
}

/**
 * Returns the shared window when all seven days are open with identical
 * times, so the editor can open in the simple daily view.
 */
export function uniformWeekWindow(
  days: Record<WeekdayKey, DayWindow | null>,
): DayWindow | null {
  const wins = WEEKDAY_KEYS.map((k) => days[k]);
  const first = wins[0];
  if (!first) return null;
  const same = wins.every(
    (w) => w && w.open === first.open && w.close === first.close,
  );
  return same ? first : null;
}

export type WeekGroup = {
  from: WeekdayKey;
  to: WeekdayKey;
  window: DayWindow | null;
};

function sameWindow(a: DayWindow | null, b: DayWindow | null): boolean {
  if (a === null || b === null) return a === b;
  return a.open === b.open && a.close === b.close;
}

/**
 * Groups consecutive Mon..Sun days sharing the same window (or all closed).
 * Non-adjacent matches stay separate so the summary reads in week order.
 */
export function groupWeek(
  days: Record<WeekdayKey, DayWindow | null>,
): WeekGroup[] {
  const groups: WeekGroup[] = [];
  for (const key of WEEKDAY_KEYS) {
    const window = days[key] ?? null;
    const last = groups[groups.length - 1];
    if (last && sameWindow(last.window, window)) {
      last.to = key;
    } else {
      groups.push({ from: key, to: key, window });
    }
  }
  return groups;
}

const DAY_SHORT: Record<WeekdayKey, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

export function formatDayRange(from: WeekdayKey, to: WeekdayKey): string {
  return from === to ? DAY_SHORT[from] : `${DAY_SHORT[from]}–${DAY_SHORT[to]}`;
}

export function formatTime12(time: string): string {
  const [hh, mm] = time.split(":");
  const hour = Number(hh);
  const suffix = hour >= 12 ? "pm" : "am";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${mm} ${suffix}`;
}

export function formatWindow(window: DayWindow | null): string {
  if (window === null) return "Closed";
  const range = `${formatTime12(window.open)} – ${formatTime12(window.close)}`;
  return window.close < window.open ? `${range} (next day)` : range;
}
