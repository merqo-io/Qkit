// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { WorkingHoursEditor } from "./working-hours-editor";
import type { Entitlement } from "@/lib/plan";
import type { BoothHours } from "@/lib/hours";

const entitlement = { autoCloseHours: true } as Entitlement;
const win = { open: "09:00", close: "17:00" };

function week(overrides: Record<string, typeof win | null> = {}) {
  return {
    mon: win,
    tue: win,
    wed: win,
    thu: win,
    fri: win,
    sat: win,
    sun: win,
    ...overrides,
  };
}

function renderEditor(value: BoothHours) {
  const onChange = vi.fn();
  render(
    <WorkingHoursEditor
      value={value}
      onChange={onChange}
      entitlement={entitlement}
    />,
  );
  return onChange;
}

describe("WorkingHoursEditor", () => {
  it("opens a saved weekly value collapsed as a grouped summary", () => {
    const onChange = renderEditor({
      mode: "weekly",
      days: week({ sat: null, sun: null }),
    } as BoothHours);
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "Mon–Fri9:00 am – 5:00 pm",
      "Sat–SunClosed",
    ]);
    expect(screen.queryByLabelText("Monday opens")).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "Edit" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Edit expands the rows and Done collapses, without emitting", () => {
    const onChange = renderEditor({
      mode: "weekly",
      days: week({ sun: null }),
    } as BoothHours);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByLabelText("Monday opens")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByLabelText("Monday opens")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Done with all seven days identical collapses to the daily row and emits the daily value", () => {
    const onChange = renderEditor({
      mode: "weekly",
      days: week({ sun: { open: "10:00", close: "17:00" } }),
    } as BoothHours);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Sunday opens"), {
      target: { value: "09:00" },
    });
    expect(screen.getByLabelText("Sunday opens")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByLabelText("Opens")).toBeTruthy();
    expect(screen.queryByLabelText("Monday opens")).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith({
      mode: "daily",
      open: "09:00",
      close: "17:00",
    });
    expect(
      screen.getByRole("button", { name: "Set different hours per day" }),
    ).toBeTruthy();
  });

  it("Done with differing days stays weekly", () => {
    renderEditor({
      mode: "weekly",
      days: week({ sun: null }),
    } as BoothHours);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByLabelText("Opens")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("returns to per-day editing from the collapsed daily row", () => {
    renderEditor({ mode: "weekly", days: week({ sun: null }) } as BoothHours);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Sunday" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Set different hours per day" }),
    );
    expect(screen.getByLabelText("Monday opens")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
  });

  it("opens expanded after switching from daily mode", () => {
    const onChange = renderEditor({
      mode: "daily",
      open: "09:00",
      close: "17:00",
    } as BoothHours);
    fireEvent.click(
      screen.getByRole("button", { name: "Set different hours per day" }),
    );
    expect(screen.getByLabelText("Monday opens")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("renders each weekday as one row with checkbox and both inputs", () => {
    renderEditor({ mode: "weekly", days: week({ sun: null }) } as BoothHours);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const row = screen
      .getByLabelText("Monday opens")
      .closest("div.flex-wrap") as HTMLElement;
    expect(within(row).getByRole("checkbox", { name: "Monday" })).toBeTruthy();
    expect(within(row).getByLabelText("Monday closes")).toBeTruthy();
    expect(within(row).getByText("Mon")).toBeTruthy();
    expect(screen.getByText("Closed")).toBeTruthy();
  });

  it("opens in daily view when all seven days share one window, without emitting", () => {
    const onChange = renderEditor({
      mode: "weekly",
      days: week(),
    } as BoothHours);
    expect((screen.getByLabelText("Opens") as HTMLInputElement).value).toBe(
      "09:00",
    );
    expect((screen.getByLabelText("Closes") as HTMLInputElement).value).toBe(
      "17:00",
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps weekly view when a day is closed", () => {
    renderEditor({ mode: "weekly", days: week({ sat: null }) } as BoothHours);
    expect(screen.queryByLabelText("Opens")).toBeNull();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  });

  it("shows a No limit state and one help line when times are empty", () => {
    renderEditor({ mode: "daily", open: "", close: "" } as BoothHours);
    expect(screen.getAllByText("No limit")).toHaveLength(2);
    expect(
      screen.getByText("Leave blank to take orders anytime."),
    ).toBeTruthy();
    expect(screen.getByLabelText("Opens")).toBeTruthy();
    expect(screen.getByLabelText("Closes")).toBeTruthy();
  });

  it("hides No limit for a field once it has a value", () => {
    renderEditor({ mode: "daily", open: "09:00", close: "" } as BoothHours);
    expect(screen.getAllByText("No limit")).toHaveLength(1);
  });

  it("shows the next-day note only when close is before open", () => {
    renderEditor({ mode: "daily", open: "18:00", close: "" } as BoothHours);
    expect(screen.queryByText(/the next day/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Closes"), {
      target: { value: "02:00" },
    });
    expect(screen.getByText("Closes 2:00 AM the next day")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Closes"), {
      target: { value: "22:00" },
    });
    expect(screen.queryByText(/the next day/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Closes"), {
      target: { value: "" },
    });
    expect(screen.queryByText(/the next day/)).toBeNull();
  });
});
