import { beforeEach, describe, expect, it, vi } from "vitest";
const { rpc, getUser, from } = vi.hoisted(() => ({
  rpc: vi.fn(),
  getUser: vi.fn(),
  from: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ rpc, from, auth: { getUser } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import { updateBoardSettings, updateCardTheme } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "vendor" } } });
  rpc.mockResolvedValue({ error: null });
});
describe("settings section patch boundary", () => {
  it("sends only the chosen field without injecting defaults", async () => {
    await expect(updateBoardSettings({ sound_id: "bell" })).resolves.toEqual({
      success: true,
    });
    expect(rpc).toHaveBeenCalledWith("patch_board_settings", {
      p_patch: { sound_id: "bell" },
    });
  });
  it.each([
    {},
    { extra: true },
    { desktop_notify: "true" },
    { undo_seconds: 99 },
  ])(
    "rejects invalid runtime patch %j before database writes",
    async (patch) => {
      await expect(
        updateBoardSettings(patch as Parameters<typeof updateBoardSettings>[0]),
      ).resolves.toMatchObject({ success: false });
      expect(rpc).not.toHaveBeenCalled();
    },
  );
  it("requires a signed-in vendor", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    await expect(
      updateBoardSettings({ sound_id: "bell" }),
    ).resolves.toMatchObject({ success: false });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("reports rejected merged timing values from the database", async () => {
    rpc.mockResolvedValue({ error: { message: "Invalid merged thresholds" } });
    await expect(updateBoardSettings({ aging_min: 20 })).resolves.toMatchObject(
      { success: false },
    );
  });
});

describe("updateCardTheme", () => {
  const updateEq = vi.fn();
  const update = vi.fn();
  let entitlementRow: Record<string, unknown> | null;

  beforeEach(() => {
    entitlementRow = null;
    updateEq.mockResolvedValue({ error: null });
    update.mockReturnValue({ eq: updateEq });
    from.mockImplementation((table: string) =>
      table === "vendor_entitlements"
        ? {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: entitlementRow,
                  error: null,
                }),
              }),
            }),
          }
        : { update },
    );
  });

  it("lets a free vendor pick clean without reading the plan", async () => {
    await expect(updateCardTheme("clean")).resolves.toEqual({ success: true });
    expect(update).toHaveBeenCalledWith({ card_theme: "clean" });
    expect(updateEq).toHaveBeenCalledWith("id", "vendor");
    expect(from).not.toHaveBeenCalledWith("vendor_entitlements");
  });

  it.each(["ticket", "receipt"] as const)(
    "refuses %s for a free vendor",
    async (theme) => {
      await expect(updateCardTheme(theme)).resolves.toMatchObject({
        success: false,
      });
      expect(update).not.toHaveBeenCalled();
    },
  );

  it("accepts ticket and receipt for a qkit-tier vendor", async () => {
    entitlementRow = {
      tier: "qkit",
      founder: false,
      stats_window: "24h",
      event_pass_starts_at: null,
      event_pass_ends_at: null,
      valid_until: null,
    };
    await expect(updateCardTheme("ticket")).resolves.toEqual({ success: true });
    await expect(updateCardTheme("receipt")).resolves.toEqual({
      success: true,
    });
    expect(update).toHaveBeenLastCalledWith({ card_theme: "receipt" });
  });

  it("refuses a lapsed qkit vendor", async () => {
    entitlementRow = {
      tier: "qkit",
      founder: false,
      stats_window: "24h",
      event_pass_starts_at: null,
      event_pass_ends_at: null,
      valid_until: new Date(Date.now() - 60_000).toISOString(),
    };
    await expect(updateCardTheme("ticket")).resolves.toMatchObject({
      success: false,
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects an unknown theme before touching the database", async () => {
    await expect(
      updateCardTheme("neon" as Parameters<typeof updateCardTheme>[0]),
    ).resolves.toMatchObject({ success: false });
    expect(from).not.toHaveBeenCalled();
  });

  it("requires a signed-in vendor", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    await expect(updateCardTheme("clean")).resolves.toMatchObject({
      success: false,
    });
    expect(update).not.toHaveBeenCalled();
  });
});
