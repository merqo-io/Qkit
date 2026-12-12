import { z } from "zod";

export const CARD_THEMES = ["clean", "ticket", "receipt"] as const;
export type CardTheme = (typeof CARD_THEMES)[number];

export const cardThemeSchema = z.enum(CARD_THEMES);

export const CARD_THEME_LABELS: Record<CardTheme, string> = {
  clean: "Clean",
  ticket: "Ticket",
  receipt: "Receipt",
};

/**
 * The skin the board actually draws. The stored choice is kept when a vendor
 * lapses to free so it returns on re-upgrade; only the render falls back.
 */
export function effectiveCardTheme(
  stored: string | null | undefined,
  entitled: boolean,
): CardTheme {
  const parsed = cardThemeSchema.safeParse(stored);
  return parsed.success && entitled ? parsed.data : "clean";
}
