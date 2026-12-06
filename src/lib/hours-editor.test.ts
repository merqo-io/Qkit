import { describe, expect, it } from "vitest";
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
} from "./hours-editor";

describe("groupWeek", () => {
  const a = { open: "09:00", close: "17:00" };
  const b = { open: "10:00", close: "22:00" };

  it("groups Mon-Fri and Sat-Sun closed", () => {
    const week = { ...emptyWeek(), mon: a, tue: a, wed: a, thu: a, fri: a };
    expect(groupWeek(week)).toEqual([
      { from: "mon", to: "fri", window: a },
      { from: "sat", to: "sun", window: null },
    ]);
  });

  it("gives every day its own group when all differ", () => {
    const week = {
      mon: { open: "01:00", close: "02:00" },
      tue: { open: "02:00", close: "03:00" },
      wed: { open: "03:00", close: "04:00" },
      thu: { open: "04:00", close: "05:00" },
      fri: { open: "05:00", close: "06:00" },
      sat: { open: "06:00", close: "07:00" },
      sun: { open: "07:00", close: "08:00" },
    };
    const groups = groupWeek(week);
    expect(groups).toHaveLength(7);
    expect(groups[0]).toEqual({ from: "mon", to: "mon", window: week.mon });
    expect(groups[6]).toEqual({ from: "sun", to: "sun", window: week.sun });
  });

  it("collapses an all-closed week to one group", () => {
    expect(groupWeek(emptyWeek())).toEqual([
      { from: "mon", to: "sun", window: null },
    ]);
  });

  it("collapses a uniform week to one group", () => {
    const week = { mon: a, tue: a, wed: a, thu: a, fri: a, sat: a, sun: a };
    expect(groupWeek(week)).toEqual([{ from: "mon", to: "sun", window: a }]);
  });

  it("does not merge non-consecutive matching days", () => {
    const week = { ...emptyWeek(), mon: a, wed: a };
    expect(groupWeek(week).map((g) => [g.from, g.to])).toEqual([
      ["mon", "mon"],
      ["tue", "tue"],
      ["wed", "wed"],
      ["thu", "sun"],
    ]);
  });

  it("distinguishes windows differing only by close time", () => {
    const week = { ...emptyWeek(), mon: a, tue: { ...a, close: "18:00" } };
    expect(groupWeek(week).slice(0, 2)).toHaveLength(2);
  });

  it("distinguishes windows differing only by open time", () => {
    const week = { ...emptyWeek(), mon: a, tue: { ...a, open: "08:00" } };
    expect(groupWeek(week).slice(0, 2)).toHaveLength(2);
  });

  it("keeps different open windows apart at the Sun boundary", () => {
    const week = { ...emptyWeek(), sat: a, sun: b };
    const groups = groupWeek(week);
    expect(groups[groups.length - 2]).toEqual({
      from: "sat",
      to: "sat",
      window: a,
    });
    expect(groups[groups.length - 1]).toEqual({
      from: "sun",
      to: "sun",
      window: b,
    });
  });

  it("treats a missing day as closed", () => {
    const week = { ...emptyWeek(), mon: undefined } as unknown as ReturnType<
      typeof emptyWeek
    >;
    expect(groupWeek(week)).toEqual([{ from: "mon", to: "sun", window: null }]);
  });
});

describe("formatDayRange", () => {
  it("formats a range with an en dash", () => {
    expect(formatDayRange("mon", "fri")).toBe("Mon–Fri");
  });
  it("formats a single day", () => {
    expect(formatDayRange("sat", "sat")).toBe("Sat");
  });
});

describe("formatTime12", () => {
  it.each([
    ["00:00", "12:00 am"],
    ["00:30", "12:30 am"],
    ["09:00", "9:00 am"],
    ["11:59", "11:59 am"],
    ["12:00", "12:00 pm"],
    ["12:45", "12:45 pm"],
    ["13:05", "1:05 pm"],
    ["23:59", "11:59 pm"],
  ])("%s -> %s", (input, out) => {
    expect(formatTime12(input)).toBe(out);
  });
});

describe("formatWindow", () => {
  it("returns Closed for null", () => {
    expect(formatWindow(null)).toBe("Closed");
  });
  it("formats a same-day window", () => {
    expect(formatWindow({ open: "09:00", close: "17:00" })).toBe(
      "9:00 am – 5:00 pm",
    );
  });
  it("marks overnight windows", () => {
    expect(formatWindow({ open: "18:00", close: "02:00" })).toBe(
      "6:00 pm – 2:00 am (next day)",
    );
  });
  it("does not mark equal open and close", () => {
    expect(formatWindow({ open: "09:00", close: "09:00" })).toBe(
      "9:00 am – 9:00 am",
    );
  });
  it("does not mark a close after open", () => {
    expect(formatWindow({ open: "09:00", close: "09:01" })).not.toContain(
      "next day",
    );
  });
});

describe("constants", () => {
  it("DEFAULT_WINDOW is 09:00–17:00", () => {
    // Assert literal values (not via the constant) so a mutated default is caught.
    expect(DEFAULT_WINDOW).toEqual({ open: "09:00", close: "17:00" });
  });

  it("emptyWeek has all seven days, each closed", () => {
    const week = emptyWeek();
    expect(Object.keys(week).sort()).toEqual([
      "fri",
      "mon",
      "sat",
      "sun",
      "thu",
      "tue",
      "wed",
    ]);
    expect(Object.values(week).every((w) => w === null)).toBe(true);
  });
});

describe("dailyHours", () => {
  it("builds a window when both ends are set", () => {
    expect(dailyHours("09:00", "17:00")).toEqual({
      mode: "daily",
      open: "09:00",
      close: "17:00",
    });
  });

  it("is null until both ends are present", () => {
    expect(dailyHours("", "")).toBeNull();
    expect(dailyHours("09:00", "")).toBeNull();
    expect(dailyHours("", "17:00")).toBeNull();
  });
});

describe("weekFromDaily", () => {
  it("prefills every day with the current daily window", () => {
    const week = weekFromDaily("08:00", "14:00");
    expect(Object.values(week)).toHaveLength(7);
    expect(week.mon).toEqual({ open: "08:00", close: "14:00" });
    expect(week.sun).toEqual({ open: "08:00", close: "14:00" });
  });

  it("falls back to the default window when daily was blank", () => {
    const week = weekFromDaily("", "");
    expect(week.wed).toEqual({ open: "09:00", close: "17:00" });
  });

  it("falls back to default when only one end is set (needs BOTH)", () => {
    // Guards `open && close` against the `open || close` mutant.
    expect(weekFromDaily("09:00", "")).toMatchObject({
      mon: { open: "09:00", close: "17:00" },
    });
    expect(weekFromDaily("", "17:00")).toMatchObject({
      mon: { open: "09:00", close: "17:00" },
    });
  });
});

describe("dailyFromWeek", () => {
  it("collapses to the first set day's window", () => {
    const week = { ...emptyWeek(), thu: { open: "10:00", close: "20:00" } };
    expect(dailyFromWeek(week, "", "")).toEqual({
      open: "10:00",
      close: "20:00",
    });
  });

  it("prefers the earliest weekday when several are set", () => {
    const week = {
      ...emptyWeek(),
      tue: { open: "06:00", close: "12:00" },
      fri: { open: "18:00", close: "23:00" },
    };
    expect(dailyFromWeek(week, "", "")).toEqual({
      open: "06:00",
      close: "12:00",
    });
  });

  it("falls back to the prior daily values when every day is closed", () => {
    expect(dailyFromWeek(emptyWeek(), "07:30", "15:30")).toEqual({
      open: "07:30",
      close: "15:30",
    });
  });
});

describe("uniformWeekWindow", () => {
  it("returns the shared window when all seven days match", () => {
    expect(uniformWeekWindow(weekFromDaily("09:00", "17:00"))).toEqual({
      open: "09:00",
      close: "17:00",
    });
  });

  it("returns null when one day differs", () => {
    const week = weekFromDaily("09:00", "17:00");
    week.wed = { open: "10:00", close: "17:00" };
    expect(uniformWeekWindow(week)).toBeNull();
  });

  it("returns null when one day is closed", () => {
    const week = weekFromDaily("09:00", "17:00");
    week.sun = null;
    expect(uniformWeekWindow(week)).toBeNull();
  });
});
