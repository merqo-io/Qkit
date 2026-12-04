"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Input, Label } from "@merqo/ui/primitives";
import { Money } from "@merqo/ui";

import { checkDiscountCode } from "@/app/o/[code]/actions";

export interface AppliedDiscount {
  code: string;
  discountCents: number;
}

interface Props {
  boothCode: string;
  subtotalCents: number;
  applied: AppliedDiscount | null;
  disabled: boolean;
  onChange: (applied: AppliedDiscount | null) => void;
}

export function DiscountCodeField({
  boothCode,
  subtotalCents,
  applied,
  disabled,
  onChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastSubtotal = useRef(subtotalCents);

  const appliedCode = applied?.code;
  useEffect(() => {
    if (lastSubtotal.current === subtotalCents) return;
    lastSubtotal.current = subtotalCents;
    if (!appliedCode) return;
    void checkDiscountCode(boothCode, appliedCode, subtotalCents).then(
      (result) => {
        if (result.success) {
          onChange({
            code: result.code,
            discountCents: result.discountCents,
          });
          return;
        }
        onChange(null);
        setError(result.error);
      },
    );
  }, [subtotalCents, appliedCode, boothCode, onChange]);

  async function apply() {
    if (value.trim().length === 0) return;
    setChecking(true);
    setError(null);
    const result = await checkDiscountCode(boothCode, value, subtotalCents);
    setChecking(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    onChange({ code: result.code, discountCents: result.discountCents });
    setValue("");
  }

  if (applied) {
    return (
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 text-base">
        <span className="min-w-0 break-words">
          <span className="font-mono font-semibold">{applied.code}</span>{" "}
          applied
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
