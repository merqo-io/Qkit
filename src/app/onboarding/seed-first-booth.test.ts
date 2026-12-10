// src/app/onboarding/seed-first-booth.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { saveBooth, saveMenuItems } = vi.hoisted(() => ({
  saveBooth: vi.fn(),
  saveMenuItems: vi.fn(),
}));

vi.mock("@/app/dashboard/booths/actions", () => ({ saveBooth, saveMenuItems }));

import { sampleMenuItems } from "@/lib/booth/sample-menu";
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
  it("creates a paused booth named for the stall with the unmodified sample menu", async () => {
    const id = await seedFirstBooth(client({ count: 0 }), "v1", "Kopitiam");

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
      sampleMenuItems().map((i) => i.name),
    );
  });

  it("seeds nothing when the vendor already has booths", async () => {
    const id = await seedFirstBooth(client({ count: 1 }), "v1", "Kopitiam");

    expect(id).toBeNull();
    expect(saveBooth).not.toHaveBeenCalled();
  });

  it("is idempotent: a retry after the first seed finds a booth and adds none", async () => {
    await seedFirstBooth(client({ count: 0 }), "v1", "Kopitiam");
    await seedFirstBooth(client({ count: 1 }), "v1", "Kopitiam");

    expect(saveBooth).toHaveBeenCalledTimes(1);
  });

  it("falls back to null when the booth cannot be created", async () => {
    saveBooth.mockResolvedValue({ success: false, error: "nope" });

    const id = await seedFirstBooth(client({ count: 0 }), "v1", "Kopitiam");

    expect(id).toBeNull();
    expect(saveMenuItems).not.toHaveBeenCalled();
  });

  it("returns null when the menu write fails", async () => {
    saveMenuItems.mockResolvedValue({ success: false, error: "nope" });

    expect(await seedFirstBooth(client({ count: 0 }), "v1", "K")).toBeNull();
  });

  it("never throws, even when a dependency does", async () => {
    saveBooth.mockRejectedValue(new Error("boom"));

    expect(await seedFirstBooth(client({ count: 0 }), "v1", "K")).toBeNull();
  });
});
