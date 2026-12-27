import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A fresh module per test stands for a fresh server instance.
const load = async () =>
  (await import("./is-missing-function")).isMissingFunction;

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("isMissingFunction", () => {
  it("warns once for each missing function", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const isMissingFunction = await load();

    expect(isMissingFunction({ code: "PGRST202" }, "first")).toBe(true);
    expect(isMissingFunction({ code: "PGRST202" }, "first")).toBe(true);
    expect(isMissingFunction({ code: "42883" }, "second")).toBe(true);

    expect(warn.mock.calls).toEqual([
      ["first not found (PGRST202), reading the tables instead"],
      ["second not found (42883), reading the tables instead"],
    ]);
  });

  it("says no, and nothing, for any other error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const isMissingFunction = await load();

    expect(isMissingFunction({ code: "57014" }, "first")).toBe(false);
    expect(isMissingFunction({}, "first")).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });
});
