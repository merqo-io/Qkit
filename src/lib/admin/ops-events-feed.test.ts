import { describe, expect, it } from "vitest";
import {
  parseOpsEventsFilter,
  shapeOpsEvents,
  windowStart,
} from "./ops-events-feed";

const UUID = "123e4567-e89b-42d3-a456-426614174000";

describe("parseOpsEventsFilter", () => {
  it("defaults to the 7 day window with no kind or vendor", () => {
    expect(parseOpsEventsFilter({})).toEqual({
      kind: undefined,
      vendor: undefined,
      window: "7d",
    });
  });

  it("accepts valid values and ignores invalid ones", () => {
    expect(
      parseOpsEventsFilter({
        kind: "action_error",
        vendor: UUID,
        window: "24h",
      }),
    ).toEqual({ kind: "action_error", vendor: UUID, window: "24h" });
    expect(
      parseOpsEventsFilter({ kind: "bogus", vendor: "nope", window: "1y" }),
    ).toEqual({ kind: undefined, vendor: undefined, window: "7d" });
  });
});

describe("windowStart", () => {
  it("subtracts the window from now", () => {
    const now = Date.parse("2026-12-10T00:00:00Z");
    expect(windowStart("24h", now)).toBe("2026-12-09T00:00:00.000Z");
    expect(windowStart("30d", now)).toBe("2026-11-10T00:00:00.000Z");
  });
});

describe("shapeOpsEvents", () => {
  it("links uuid refs to the order inspector and names vendors", () => {
    const out = shapeOpsEvents(
      [
        {
          id: 1,
          vendor_id: "v1",
          kind: "action_error",
          ref: UUID,
          code: "boom",
          created_at: "2026-12-01T00:00:00Z",
        },
        {
          id: 2,
          vendor_id: "v2",
          kind: "webhook_rejected",
          ref: "not-a-uuid",
          code: "bad_sig",
          created_at: "2026-12-01T00:00:00Z",
        },
      ],
      new Map([["v1", "Kopi Stall"]]),
    );
    expect(out[0]).toMatchObject({
      vendorName: "Kopi Stall",
      orderHref: `/admin/orders/${UUID}`,
    });
    expect(out[1]).toMatchObject({
      vendorName: "Unknown vendor",
      orderHref: null,
    });
  });
});
