import { z } from "zod";

import type { MenuItem } from "@/lib/types";

export type DiscountKind = "percent" | "fixed" | "free_item";

const CODE_PATTERN = /^[A-Z0-9_-]{3,24}$/;

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

/**
 * Cents taken off a subtotal. Mirrors qkit.resolve_discount (migration 0134):
 * percent rounds down, a fixed `value` is in dollars, and the result never
 * exceeds the subtotal so a total cannot go negative. free_item is priced by
 * the database from the menu item, so it has no client-side formula.
 */
export function computeDiscountCents(
  kind: "percent" | "fixed",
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

export function describeDiscount(
  kind: DiscountKind,
  value: number | null,
  itemName?: string,
): string {
  if (kind === "free_item") return `Free: ${itemName ?? "item"}`;
  const amount = value ?? 0;
  return kind === "percent" ? `${amount}% off` : `$${amount.toFixed(2)} off`;
}

type LineInput = {
  menuItemId: string;
  quantity: number;
  options?: ReadonlyArray<{ group: string; choice: string }>;
};

/** Cart lines in the shape preview_discount reads, so a free_item code can find its item. */
export function previewLines(items: readonly LineInput[]) {
  return items.map((it) => ({
    menuItemId: it.menuItemId,
    quantity: it.quantity,
    options: (it.options ?? []).map((o) => ({
      group: o.group,
      choice: o.choice,
    })),
  }));
}

export const previewLinesSchema = z
  .array(
    z.object({
      menuItemId: z.string().min(1).max(200),
      quantity: z.number().int().min(1).max(1000),
      options: z
        .array(
          z.object({
            group: z.string().min(1).max(100),
            choice: z.string().min(1).max(100),
          }),
        )
        .max(20)
        .default([]),
    }),
  )
  .max(100);

/** Why a menu item cannot back a free_item code, or null when it can. */
export function freeItemIssue(
  menu: readonly MenuItem[],
  itemId: string,
): string | null {
  const item = menu.find((m) => m.id === itemId);
  if (!item) return "Pick an item from that booth's menu";
  if (!item.price_cents || item.price_cents <= 0)
    return "That item has no price, so it cannot be given free";
  return null;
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

const blankToUndefined = (v: unknown) =>
  v === "" || v === null || (typeof v === "number" && Number.isNaN(v))
    ? undefined
    : v;

export const createDiscountCodeSchema = z
  .object({
    code: z
      .string()
      .transform(normalizeCode)
      .pipe(
        z.string().regex(CODE_PATTERN, "Use 3 to 24 letters, numbers, - or _"),
      ),
    kind: z.enum(["percent", "fixed", "free_item"]),
    value: z.preprocess(
      blankToUndefined,
      z.coerce
        .number()
        .positive("Enter an amount above zero")
        .max(10_000)
        .optional(),
    ),
    boothId: z.preprocess(
      blankToUndefined,
      z.string().uuid("Pick a booth").optional(),
    ),
    itemId: z.preprocess(
      blankToUndefined,
      z.string().min(1).max(200).optional(),
    ),
    expiresOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .or(z.literal("")),
    maxUses: z.preprocess(
      blankToUndefined,
      z.coerce.number().int().min(1).max(1_000_000).optional(),
    ),
  })
  .superRefine((d, ctx) => {
    // Judged on the instant the code would be stored with, so today in
    // Singapore is still accepted.
    const expires = d.expiresOn && expiryInstant(d.expiresOn);
    if (expires && Date.parse(expires) <= Date.now())
      ctx.addIssue({
        code: "custom",
        path: ["expiresOn"],
        message: "Pick a last day that is today or later",
      });
    if (d.kind === "free_item") {
      if (!d.boothId)
        ctx.addIssue({
          code: "custom",
          path: ["boothId"],
          message: "A free item code needs a booth",
        });
      if (!d.itemId)
        ctx.addIssue({
          code: "custom",
          path: ["itemId"],
          message: "Pick the free item",
        });
      return;
    }
    if (d.value === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "Enter an amount above zero",
      });
      return;
    }
    if (d.kind === "percent" && (d.value < 1 || d.value > 100))
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "Percent must be between 1 and 100",
      });
  });

export type CreateDiscountCodeInput = z.input<typeof createDiscountCodeSchema>;

/** End of the chosen day in Singapore time, so "expires 5 Dec" still works all of the 5th. */
export function expiryInstant(expiresOn: string | undefined): string | null {
  if (!expiresOn) return null;
  return new Date(`${expiresOn}T23:59:59+08:00`).toISOString();
}
