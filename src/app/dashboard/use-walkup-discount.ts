"use client";

import { useState } from "react";

import { previewLines } from "@/lib/discount";
import type { CartItem } from "@/lib/types";
import { checkWalkupDiscountCode } from "./walkup-actions";

// A priced code and the subtotal it was priced against: a cart change makes
// the figure stale, so it only counts while the subtotal still matches.
interface AppliedDiscount {
  code: string;
  discountCents: number;
  label: string | null;
  subtotal: number;
}

/**
 * The walk-up dialog's discount code field: the typed text, the last priced
 * result and its inline error. The server re-prices and redeems the code when
 * the order is placed, so this only drives what the summary shows.
 */
export function useWalkupDiscount(
  boothId: string,
  subtotal: number,
  items: readonly CartItem[],
) {
  const [input, setInput] = useState("");
  const [applied, setApplied] = useState<AppliedDiscount | null>(null);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const active = applied && applied.subtotal === subtotal ? applied : null;

  function reset() {
    setInput("");
    setApplied(null);
    setError(null);
  }

  function onInputChange(value: string) {
    setInput(value);
    setApplied(null);
    setError(null);
  }

  async function apply() {
    if (!input.trim() || subtotal <= 0) return;
    setApplying(true);
    setError(null);
    try {
      const res = await checkWalkupDiscountCode(
        boothId,
        input,
        subtotal,
        previewLines(items),
      );
      if (!res.success) {
        setApplied(null);
        setError(res.error);
        return;
      }
      setApplied({
        code: res.code,
        discountCents: res.discountCents,
        label: res.label,
        subtotal,
      });
    } catch {
      setError("Could not check that code.");
    } finally {
      setApplying(false);
    }
  }

  return {
    input,
    error,
    applying,
    discountCents: active?.discountCents ?? 0,
    label: active ? (active.label ?? active.code) : undefined,
    reset,
    onInputChange,
    apply,
  };
}
