"use client";

import { Money } from "@merqo/ui";
import { Minus, Plus, ShoppingCart } from "lucide-react";
import { Button, Input, Label } from "@merqo/ui/primitives";

import type { useCart } from "@/hooks/use-cart";
import { count, formatOptions } from "@/lib/utils";

function CartLines({
  entries,
  onDecrement,
  onIncrement,
  priced,
  subtotal,
  discountCents,
  discountLabel,
}: {
  entries: ReturnType<typeof useCart>["entries"];
  onDecrement: (key: string) => void;
  onIncrement: (key: string) => void;
  priced: boolean;
  subtotal: number;
  discountCents: number;
  discountLabel?: string;
}) {
  return (
    <div className="space-y-3">
      {entries.map(([key, item]) => {
        const options = formatOptions(item.options);
        return (
          <div key={key} className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{item.name}</p>
              {options && (
                <p className="truncate text-xs text-muted-foreground">
                  {options}
                </p>
              )}
              {item.price_cents !== null && item.price_cents !== undefined && (
                <p className="font-mono text-xs text-muted-foreground">
                  <Money cents={item.price_cents * item.quantity} />
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-8 rounded-lg pointer-coarse:size-11"
                onClick={() => onDecrement(key)}
                aria-label={`Decrease ${item.name}`}
              >
                <Minus className="size-3" />
              </Button>
              <span className="w-4 text-center font-mono text-sm font-bold">
                {item.quantity}
              </span>
              <Button
                type="button"
                size="icon"
                className="size-8 rounded-lg pointer-coarse:size-11"
                onClick={() => onIncrement(key)}
                aria-label={`Increase ${item.name}`}
              >
                <Plus className="size-3" />
              </Button>
            </div>
          </div>
        );
      })}
      {priced && discountCents > 0 && (
        <div className="space-y-1 border-t border-border pt-3 text-sm">
          <div className="flex items-baseline justify-between text-muted-foreground">
            <span>Subtotal</span>
            <span className="font-mono">
              <Money cents={subtotal} />
            </span>
          </div>
          <div className="flex items-baseline justify-between text-muted-foreground">
            <span className="truncate">Discount {discountLabel}</span>
            <span className="font-mono">
              -<Money cents={discountCents} />
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function DiscountField({
  code,
  label,
  error,
  applying,
  canApply,
  onChange,
  onApply,
}: {
  code: string;
  label?: string;
  error: string | null;
  applying: boolean;
  canApply: boolean;
  onChange: (code: string) => void;
  onApply: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label
        htmlFor="walkup-discount-code"
        className="text-xs font-semibold tracking-wider text-muted-foreground uppercase"
      >
        Discount code (optional)
      </Label>
      <div className="flex gap-2">
        <Input
          id="walkup-discount-code"
          value={code}
          onChange={(e) => onChange(e.target.value)}
          className="h-11 min-w-0 flex-1 rounded-xl uppercase"
          maxLength={24}
          autoCapitalize="characters"
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "walkup-discount-error" : undefined}
        />
        <Button
          type="button"
          variant="outline"
          className="h-11 min-w-11 rounded-xl"
          disabled={applying || !code.trim() || !canApply}
          onClick={onApply}
        >
          {applying ? "Checking…" : "Apply"}
        </Button>
      </div>
      {error && (
        <p
          id="walkup-discount-error"
          role="alert"
          className="text-xs text-destructive"
        >
          {error}
        </p>
      )}
      {code.trim() && !label && !error && !applying && (
        <p className="text-xs text-muted-foreground">
          Tap Apply to see the discount
        </p>
      )}
    </div>
  );
}

interface Props {
  entries: ReturnType<typeof useCart>["entries"];
  itemCount: number;
  subtotal: number;
  discountCents: number;
  discountLabel?: string;
  total: number;
  priced: boolean;
  discountCode: string;
  onDiscountCodeChange: (code: string) => void;
  onApplyDiscount: () => void;
  applyingDiscount: boolean;
  discountError: string | null;
  customerName: string;
  onCustomerNameChange: (name: string) => void;
  expectsPayment: boolean;
  submitLabel: string;
  boothName?: string;
  submitDisabled: boolean;
  onDecrement: (key: string) => void;
  onIncrement: (key: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  cancelDisabled: boolean;
}

/** The order summary pane: cart lines, customer name and the submit button. */
export function WalkupOrderSummary({
  entries,
  itemCount,
  subtotal,
  discountCents,
  discountLabel,
  total,
  priced,
  discountCode,
  onDiscountCodeChange,
  onApplyDiscount,
  applyingDiscount,
  discountError,
  customerName,
  onCustomerNameChange,
  expectsPayment,
  submitLabel,
  boothName,
  submitDisabled,
  onDecrement,
  onIncrement,
  onSubmit,
  onCancel,
  cancelDisabled,
}: Props) {
  const hasItems = entries.length > 0;
  return (
    // On phones the menu and this pane share one scroller. `contents` makes
    // the footer a child of it, so its sticky position holds over the menu too.
    <div className="contents md:flex md:w-72 md:shrink-0 md:flex-col md:overflow-hidden md:border-l md:border-border">
      <div className="shrink-0 grow space-y-4 border-t border-border p-4 md:flex-1 md:shrink md:overflow-y-auto md:border-t-0">
        <h2 className="flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
          <ShoppingCart className="size-3.5" />
          Order{hasItems && ` (${count(itemCount, "item")})`}
        </h2>

        {hasItems ? (
          <CartLines
            entries={entries}
            onDecrement={onDecrement}
            onIncrement={onIncrement}
            priced={priced}
            subtotal={subtotal}
            discountCents={discountCents}
            discountLabel={discountLabel}
          />
        ) : (
          <p className="text-sm text-muted-foreground">Tap items to add them</p>
        )}

        <div className="space-y-1.5">
          <Label
            htmlFor="walkup-customer-name"
            className="text-xs font-semibold tracking-wider text-muted-foreground uppercase"
          >
            Customer name
          </Label>
          <Input
            id="walkup-customer-name"
            value={customerName}
            onChange={(e) => onCustomerNameChange(e.target.value)}
            placeholder="Walk-up"
            className="h-10 rounded-xl"
            maxLength={100}
          />
        </div>

        <DiscountField
          code={discountCode}
          label={discountLabel}
          error={discountError}
          applying={applyingDiscount}
          canApply={hasItems && priced}
          onChange={onDiscountCodeChange}
          onApply={onApplyDiscount}
        />

        {/* A free order has nothing to collect, so no payment step
            follows it (see pendingPayment in walkup-actions). */}
        {expectsPayment && total > 0 && (
          <p className="text-xs text-muted-foreground">
            Payment comes next. After you add the order, this screen shows the
            amount and your payment QR for the customer.
          </p>
        )}
      </div>

      <div className="sticky bottom-0 z-10 space-y-2 border-t border-border bg-background p-4">
        {priced && hasItems && (
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              Total
            </span>
            <span className="font-mono text-lg font-bold">
              <Money cents={total} />
            </span>
          </div>
        )}
        {boothName && (
          <p className="text-center text-sm font-medium">
            For <span className="font-semibold">{boothName}</span>
          </p>
        )}
        <div className="flex gap-2">
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="h-12 rounded-xl px-3 pointer-coarse:h-14"
            disabled={cancelDisabled}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="lg"
            className="h-12 min-w-0 flex-1 rounded-xl px-2 font-semibold whitespace-normal pointer-coarse:h-14"
            disabled={submitDisabled}
            onClick={onSubmit}
          >
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
