import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTurns, passTurn, resetTurns } from "./late-turns";

const order = (n: number) => ({
  id: `o${n}`,
  created_at: `2026-08-11T00:00:${String(n).padStart(2, "0")}Z`,
});
const ids = (list: { id: string }[]) => list.map((c) => c.id);

beforeEach(() => {
  resetTurns();
  vi.spyOn(Math, "random").mockReturnValue(0);
});
afterEach(() => vi.restoreAllMocks());

describe("nextTurns", () => {
  it("walks the list and wraps round", () => {
    const list = [order(1), order(2), order(3)];
    const first = nextTurns("a", list, 2);
    expect(ids(first)).toEqual(["o1", "o2"]);
    passTurn("a", first[1]);
    expect(ids(nextTurns("a", list, 2))).toEqual(["o3", "o1"]);
  });

  it("keeps its place when orders join and leave", () => {
    passTurn("a", order(2));
    expect(ids(nextTurns("a", [order(3), order(4)], 1))).toEqual(["o3"]);
    expect(ids(nextTurns("a", [order(1), order(5)], 1))).toEqual(["o5"]);
  });

  it("keeps lanes apart, and starts a new one anywhere", () => {
    passTurn("a", order(1));
    vi.mocked(Math.random).mockReturnValue(0.99);
    expect(ids(nextTurns("b", [order(1), order(2)], 1))).toEqual(["o2"]);
  });

  it("gives nothing from an empty list", () => {
    expect(nextTurns("a", [], 2)).toEqual([]);
  });
});
