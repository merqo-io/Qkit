import { z } from "zod";

export type DiscountKind = "percent" | "fixed";

const CODE_PATTERN = /^[A-Z0-9_-]{3,24}$/;

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

/**
 * Cents taken off a subtotal. Mirrors qkit.resolve_discount (migration 0129):
 * percent rounds down, a fixed `value` is in dollars, and the result never
 * exceeds the subtotal so a total cannot go negative.
 */
export function computeDiscountCents(
  kind: DiscountKind,
  value: number,
  subtotalCents: number,
): number {
  if (subtotalCents <= 0 || value <= 0) return 0;
  const raw =
    kind === "percent"
      ? Math.floor((subtotalCents * value) / 100)
      : Math.round(value * 100);
  return Math.min(Math.max(raw, 0), subtotalCents);
}

export function describeDiscount(kind: DiscountKind, value: number): string {
  return kind === "percent" ? `${value}% off` : `$${value.toFixed(2)} off`;
}

const MESSAGES: ReadonlyArray<[marker: string, message: string]> = [
  ["DISCOUNT_EXPIRED", "Code expired"],
  ["DISCOUNT_USED_UP", "This code has been used up"],
  ["DISCOUNT_INVALID", "Code not valid"],
];

/** Customer copy for a discount RAISE from preview_discount or place_order, else null. */
export function discountErrorMessage(raw: string): string | null {
  return MESSAGES.find(([marker]) => raw.includes(marker))?.[1] ?? null;
}

export const discountCodeInputSchema = z
  .string()
  .transform(normalizeCode)
  .pipe(z.string().min(1).max(24));

export const createDiscountCodeSchema = z
  .object({
    code: z
      .string()
      .transform(normalizeCode)
      .pipe(
        z.string().regex(CODE_PATTERN, "Use 3 to 24 letters, numbers, - or _"),
      ),
    kind: z.enum(["percent", "fixed"]),
    value: z.coerce.number().positive("Enter an amount above zero").max(10_000),
    expiresOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .or(z.literal("")),
    maxUses: z.preprocess(
      (v) => (v === "" || v === null ? undefined : v),
      z.coerce.number().int().min(1).max(1_000_000).optional(),
    ),
  })
  .refine((d) => d.kind !== "percent" || (d.value >= 1 && d.value <= 100), {
    path: ["value"],
    message: "Percent must be between 1 and 100",
  });

export type CreateDiscountCodeInput = z.infer<typeof createDiscountCodeSchema>;

/** End of the chosen day in Singapore time, so "expires 5 Dec" still works all of the 5th. */
export function expiryInstant(expiresOn: string | undefined): string | null {
  if (!expiresOn) return null;
  return new Date(`${expiresOn}T23:59:59+08:00`).toISOString();
}
