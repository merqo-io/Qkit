"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { checkDiscountCode } from "@/app/o/[code]/actions";
import { previewLines } from "@/lib/discount";
import type { AppliedDiscount } from "./discount-code-field";

type PreviewLine = Parameters<typeof previewLines>[0][number];

export function useDiscountRecheck(
  boothCode: string,
  subtotalCents: number,
  lines: readonly PreviewLine[],
) {
  const [discount, setDiscountState] = useState<AppliedDiscount | null>(null);
  const [discountError, setDiscountError] = useState<string | null>(null);
  const linesKey = JSON.stringify(previewLines(lines));
  const cartKey = `${subtotalCents}|${linesKey}`;
  const appliedCode = discount?.code;
  const validatedKey = discount?.cartKey;

  const setDiscount = useCallback((next: AppliedDiscount | null) => {
    setDiscountError(null);
    setDiscountState(next);
  }, []);

  const dismissDiscountError = useCallback(() => setDiscountError(null), []);

  useEffect(() => {
    if (!appliedCode || validatedKey === cartKey) return;
    let stale = false;
    void checkDiscountCode(
      boothCode,
      appliedCode,
      subtotalCents,
      JSON.parse(linesKey),
    ).then((result) => {
      if (stale) return;
      if (result.success) {
        setDiscountState({
          code: result.code,
          discountCents: result.discountCents,
          label: result.label,
          cartKey,
        });
        return;
      }
      setDiscountState(null);
      setDiscountError(result.error);
      toast.error(result.error);
    });
    return () => {
      stale = true;
    };
  }, [boothCode, subtotalCents, linesKey, cartKey, appliedCode, validatedKey]);

  return { discount, setDiscount, discountError, dismissDiscountError };
}
