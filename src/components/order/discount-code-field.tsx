"use client";

import { useEffect, useState } from "react";
import { Button, Input, Label } from "@merqo/ui/primitives";
import { Money } from "@merqo/ui";

import { checkDiscountCode } from "@/app/o/[code]/actions";
import { previewLines } from "@/lib/discount";

export interface AppliedDiscount {
  code: string;
  discountCents: number;
  label: string | null;
  cartKey: string;
}

type PreviewLine = Parameters<typeof previewLines>[0][number];

interface Props {
  boothCode: string;
  subtotalCents: number;
  lines: readonly PreviewLine[];
  applied: AppliedDiscount | null;
  disabled: boolean;
  onChange: (applied: AppliedDiscount | null) => void;
}

export function DiscountCodeField({
  boothCode,
  subtotalCents,
  lines,
  applied,
  disabled,
  onChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linesKey = JSON.stringify(previewLines(lines));
  const cartKey = `${subtotalCents}|${linesKey}`;

  const appliedCode = applied?.code;
  const validatedKey = applied?.cartKey;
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
        onChange({
          code: result.code,
          discountCents: result.discountCents,
          label: result.label,
          cartKey,
        });
        return;
      }
      onChange(null);
      setError(result.error);
    });
    return () => {
      stale = true;
    };
  }, [
    subtotalCents,
    linesKey,
    cartKey,
    appliedCode,
    validatedKey,
    boothCode,
    onChange,
  ]);

  async function apply() {
    if (value.trim().length === 0) return;
    setChecking(true);
    setError(null);
    const result = await checkDiscountCode(
      boothCode,
      value,
      subtotalCents,
      JSON.parse(linesKey),
    );
    setChecking(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    onChange({
      code: result.code,
      discountCents: result.discountCents,
      label: result.label,
      cartKey,
    });
    setValue("");
  }

  if (applied) {
    return (
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 text-base">
        <span className="min-w-0 break-words">
          <span className="font-mono font-semibold">{applied.code}</span>{" "}
          applied
          {applied.label && (
            <span className="block text-sm text-muted-foreground">
              {applied.label}
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-3">
          <span className="font-mono text-muted-foreground">
            -<Money cents={applied.discountCents} />
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-11 text-base"
            disabled={disabled}
            onClick={() => {
              onChange(null);
              setError(null);
            }}
          >
            Remove
          </Button>
        </span>
      </div>
    );
  }

  if (!open) {
    return (
      <div className="px-4 py-2">
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-11 p-0 text-base"
          onClick={() => setOpen(true)}
        >
          Have a code?
        </Button>
        {error && (
          <p role="alert" className="text-base font-medium text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2 px-4 py-2.5">
      <Label
        htmlFor="discountCode"
        className="text-[13px] font-semibold uppercase tracking-wider text-muted-foreground"
      >
        Discount code
      </Label>
      <div className="flex gap-2">
        <Input
          id="discountCode"
          value={value}
          autoCapitalize="characters"
          autoComplete="off"
          className="h-11 rounded-xl font-mono uppercase"
          aria-invalid={!!error}
          aria-describedby={error ? "discountCode-error" : undefined}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void apply();
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          className="h-11 rounded-xl text-base"
          disabled={disabled || checking || value.trim().length === 0}
          onClick={() => void apply()}
        >
          {checking ? "Checking…" : "Apply"}
        </Button>
      </div>
      {error && (
        <p
          id="discountCode-error"
          role="alert"
          className="text-base font-medium text-destructive"
        >
          {error}
        </p>
      )}
    </div>
  );
}
