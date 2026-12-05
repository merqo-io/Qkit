// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadCustomerName, saveCustomerName } from "./customer-name-storage";

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("customer-name-storage", () => {
  it("round-trips a trimmed name", () => {
    saveCustomerName("  Ada ");
    expect(loadCustomerName()).toBe("Ada");
  });

  it("returns an empty string when nothing is saved", () => {
    expect(loadCustomerName()).toBe("");
  });

  it("ignores a blank name", () => {
    saveCustomerName("   ");
    expect(window.localStorage.getItem("qkit:customer-name")).toBeNull();
  });

  it("does not throw when storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    expect(loadCustomerName()).toBe("");
    expect(() => saveCustomerName("Ada")).not.toThrow();
  });
});
