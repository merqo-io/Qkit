// src/app/onboarding/seed-first-booth.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { saveBooth, saveMenuItems } = vi.hoisted(() => ({
  saveBooth: vi.fn(),
  saveMenuItems: vi.fn(),
}));

vi.mock("@/app/dashboard/booths/actions", () => ({ saveBooth, saveMenuItems }));

import { starterMenuItems } from "@/lib/booth/starter-templates";
import { seedFirstBooth } from "./seed-first-booth";

function client(result: { count: number | null; error?: unknown }) {
  const eq = vi.fn().mockResolvedValue({ error: null, ...result });
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return { from } as never;
}

beforeEach(() => {
  saveBooth.mockReset();
  saveMenuItems.mockReset();
  saveBooth.mockResolvedValue({ success: true, boothId: "b1" });
  saveMenuItems.mockResolvedValue({ success: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("seedFirstBooth", () => {
  it("creates a paused booth named for the stall with the drinks starter menu", async () => {
    const id = await seedFirstBooth(
      client({ count: 0 }),
      "v1",
      "Kopitiam",
      "drinks",
    );

    expect(id).toBe("b1");
    expect(saveBooth).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Kopitiam",
        is_active: false,
        requires_arrival_confirm: true,
      }),
    );
    const items = saveMenuItems.mock.calls[0][1];
    expect(saveMenuItems.mock.calls[0][0]).toBe("b1");
    expect(items.length).toBeGreaterThanOrEqual(3);
    expect(items.map((i: { name: string }) => i.name)).toEqual(
      starterMenuItems("drinks").map((i) => i.name),
    );
  });

  it("seeds the chosen template, including its option group", async () => {
    await seedFirstBooth(client({ count: 0 }), "v1", "Tees", "merch");

    const items = saveMenuItems.mock.calls[0][1] as Array<{
      name: string;
      option_groups?: Array<{ label: string }>;
    }>;
    expect(items.map((i) => i.name)).toContain("T-shirt");
    expect(items[0].option_groups?.[0].label).toBe("Size");
  });

  it("seeds nothing when the vendor already has booths", async () => {
    const id = await seedFirstBooth(
      client({ count: 1 }),
      "v1",
      "Kopitiam",
      "drinks",
    );

    expect(id).toBeNull();
    expect(saveBooth).not.toHaveBeenCalled();
  });

  it("is idempotent: a retry after the first seed finds a booth and adds none", async () => {
    await seedFirstBooth(client({ count: 0 }), "v1", "Kopitiam", "drinks");
    await seedFirstBooth(client({ count: 1 }), "v1", "Kopitiam", "drinks");

    expect(saveBooth).toHaveBeenCalledTimes(1);
  });

  it("falls back to null when the booth cannot be created", async () => {
    saveBooth.mockResolvedValue({ success: false, error: "nope" });

    const id = await seedFirstBooth(
      client({ count: 0 }),
      "v1",
      "Kopitiam",
      "drinks",
    );

    expect(id).toBeNull();
    expect(saveMenuItems).not.toHaveBeenCalled();
  });

  it("returns null when the menu write fails", async () => {
    saveMenuItems.mockResolvedValue({ success: false, error: "nope" });

    expect(
      await seedFirstBooth(client({ count: 0 }), "v1", "K", "drinks"),
    ).toBeNull();
  });

  it("never throws, even when a dependency does", async () => {
    saveBooth.mockRejectedValue(new Error("boom"));

    expect(
      await seedFirstBooth(client({ count: 0 }), "v1", "K", "drinks"),
    ).toBeNull();
  });
});
