import { describe, expect, it } from "vitest";

import { loadCardTheme } from "@/lib/load-card-theme";

type Read = { data: unknown; error: unknown };

const PAID = {
  tier: "qkit",
  founder: false,
  stats_window: "90d",
  event_pass_starts_at: null,
  event_pass_ends_at: null,
  valid_until: null,
};

function client(vendor: Read | Error, entitlement: Read) {
  return {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => {
            if (table !== "vendors") return Promise.resolve(entitlement);
            return vendor instanceof Error
              ? Promise.reject(vendor)
              : Promise.resolve(vendor);
          },
        }),
      }),
    }),
  } as unknown as Parameters<typeof loadCardTheme>[0];
}

const stored = (card_theme: string): Read => ({
  data: { card_theme },
  error: null,
});
const plan = (data: unknown): Read => ({ data, error: null });
const failed: Read = { data: null, error: { message: "x" } };
const LAPSED = { ...PAID, valid_until: "2000-01-01T00:00:00Z" };

describe("loadCardTheme", () => {
  it.each([
    ["paid ticket", stored("ticket"), plan(PAID), "ticket"],
    ["paid receipt", stored("receipt"), plan(PAID), "receipt"],
    ["free vendor", stored("receipt"), plan(null), "clean"],
    ["lapsed plan", stored("ticket"), plan(LAPSED), "clean"],
    ["vendor read error", failed, plan(PAID), "clean"],
    ["vendor read throw", new Error("down"), plan(PAID), "clean"],
    ["unknown theme", stored("neon"), plan(PAID), "clean"],
    ["plan read error", stored("ticket"), failed, "clean"],
  ])("%s", async (_name, vendor, entitlement, theme) => {
    const supabase = client(vendor, entitlement);
    expect(await loadCardTheme(supabase, "v1")).toBe(theme);
  });
});
