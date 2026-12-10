import { describe, expect, it } from "vitest";

import type { BoardOrder } from "@/lib/types";
import { defaultBoardBoothId, groupVisibleOrders } from "./board-derive";

function o(id: string, status: string): BoardOrder {
  return {
    id,
    status,
    booth_id: "b1",
    payment_status: "not_required",
  } as unknown as BoardOrder;
}

describe("groupVisibleOrders", () => {
  const visible = [
    o("p", "pending"),
    o("c", "confirmed"),
    o("m", "preparing"),
    o("r", "ready"),
    o("d", "completed"),
    o("x", "cancelled"),
  ];
  const groups = groupVisibleOrders(visible, [], new Set());

  it("splits orders into Incoming, Preparing and Ready", () => {
    expect(groups.incoming.map((x) => x.id)).toEqual(["p", "c", "x"]);
    expect(groups.preparing.map((x) => x.id)).toEqual(["m"]);
    expect(groups.ready.map((x) => x.id)).toEqual(["r", "d"]);
  });

  it("keeps the batch id groups per column", () => {
    expect(groups.preparingIds).toEqual(["m"]);
    expect(groups.readyIds).toEqual(["r"]);
    expect(groups.batchableIds).toEqual(["m", "r"]);
    expect(groups.startableIds).toEqual(["p"]);
  });

  it("never lists an unpaid or arrival-gated order as startable", () => {
    const pay = (id: string, payment_status: string, booth_id = "b1") =>
      ({
        id,
        status: "pending",
        booth_id,
        payment_status,
      }) as unknown as BoardOrder;
    const g = groupVisibleOrders(
      [
        pay("claimed", "claimed"),
        pay("pending", "pending"),
        pay("paid", "confirmed"),
        pay("gated", "confirmed", "b2"),
      ],
      [{ id: "b2", requires_arrival_confirm: true }] as never,
      new Set(),
    );
    expect(g.startableIds).toEqual(["paid"]);
  });

  it("collects the booths with self-checkout pickup", () => {
    const g = groupVisibleOrders(
      visible,
      [{ id: "b1", pickup_scan_enabled: true }, { id: "b2" }] as never,
      new Set(),
    );
    expect([...g.pickupScan]).toEqual(["b1"]);
  });

  it("counts ticked orders against the column they sit in", () => {
    const ticked = groupVisibleOrders(visible, [], new Set(["m", "r", "gone"]));
    expect(ticked.tickedPreparing).toEqual(["m"]);
    expect(ticked.tickedReady).toEqual(["r"]);
  });
});

describe("defaultBoardBoothId", () => {
  const A = { id: "a", active: true, walkup_default: false };
  const B = { id: "b", active: true, walkup_default: false };
  const C = { id: "c", active: true, walkup_default: true };
  const live = (x: { active: boolean }) => x.active;

  it("follows a filtered tab", () => {
    expect(defaultBoardBoothId([A, B], "b", live, "a")).toBe("b");
  });

  it("takes the only active booth", () => {
    expect(
      defaultBoardBoothId([{ ...A, active: false }, B], "all", live, "a"),
    ).toBe("b");
  });

  it("takes the last chosen booth while it is still active", () => {
    expect(defaultBoardBoothId([A, B, C], "all", live, "b")).toBe("b");
  });

  it("ignores a last chosen booth that is paused or gone", () => {
    expect(
      defaultBoardBoothId([A, { ...B, active: false }, C], "all", live, "b"),
    ).toBe("c");
    expect(defaultBoardBoothId([A, B, C], "all", live, "zzz")).toBe("c");
  });

  it("takes the walk-up booth when nothing was chosen", () => {
    expect(defaultBoardBoothId([A, B, C], "all", live, null)).toBe("c");
  });

  it("ignores a paused walk-up booth and takes the first active one", () => {
    expect(
      defaultBoardBoothId([A, B, { ...C, active: false }], "all", live, null),
    ).toBe("a");
  });

  it("falls back to the first booth when none is active", () => {
    expect(
      defaultBoardBoothId(
        [
          { ...A, active: false },
          { ...B, active: false },
        ],
        "all",
        live,
        null,
      ),
    ).toBe("a");
  });

  it("returns undefined for no booths", () => {
    expect(defaultBoardBoothId([], "all", live, null)).toBeUndefined();
  });
});
