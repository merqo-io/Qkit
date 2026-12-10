import { describe, expect, it } from "vitest";

import type { BoardSettings } from "@/lib/types";
import { readyAutoClearMs } from "./board-card-renderer";

const settings = (min: number | null) =>
  ({ ready_auto_clear_min: min }) as unknown as BoardSettings;

describe("readyAutoClearMs", () => {
  it("converts the configured minutes to milliseconds", () => {
    expect(readyAutoClearMs(settings(3), "b1", new Set())).toBe(180_000);
  });

  it("is null when auto-clear is off", () => {
    expect(readyAutoClearMs(settings(null), "b1", new Set())).toBeNull();
  });

  it("is null for a booth with self-checkout pickup", () => {
    expect(readyAutoClearMs(settings(3), "b1", new Set(["b1"]))).toBeNull();
  });

  it("is unchanged for other booths when one has self-checkout pickup", () => {
    expect(readyAutoClearMs(settings(3), "b2", new Set(["b1"]))).toBe(180_000);
  });
});
