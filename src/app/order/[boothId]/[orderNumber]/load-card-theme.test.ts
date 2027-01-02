import { describe, expect, it } from "vitest";

import { loadCardTheme } from "./load-card-theme";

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

describe("loadCardTheme", () => {
  it.each(["ticket", "receipt"])(
    "wears the vendor's %s theme on a paid plan",
    async (theme) => {
      const supabase = client(stored(theme), { data: PAID, error: null });
      expect(await loadCardTheme(supabase, "v1")).toBe(theme);
    },
  );

  it("answers Clean for a free vendor with a stored paid theme", async () => {
    const supabase = client(stored("receipt"), { data: null, error: null });
    expect(await loadCardTheme(supabase, "v1")).toBe("clean");
  });

  it("answers Clean once the paid plan has lapsed", async () => {
    const supabase = client(stored("ticket"), {
      data: { ...PAID, valid_until: "2000-01-01T00:00:00Z" },
      error: null,
    });
    expect(await loadCardTheme(supabase, "v1")).toBe("clean");
  });

  it.each([
    ["the vendor read errors", { data: null, error: { message: "x" } }],
    ["the vendor read throws", new Error("down")],
    ["the theme is unknown", stored("neon")],
  ])("answers Clean when %s", async (_name, vendor) => {
    const supabase = client(vendor, { data: PAID, error: null });
    expect(await loadCardTheme(supabase, "v1")).toBe("clean");
  });

  it("answers Clean when the plan cannot be read", async () => {
    const supabase = client(stored("ticket"), {
      data: null,
      error: { message: "x" },
    });
    expect(await loadCardTheme(supabase, "v1")).toBe("clean");
  });
});
