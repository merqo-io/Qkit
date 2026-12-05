"use client";

import type { FieldErrors, UseFormRegister } from "react-hook-form";
import Link from "next/link";
import { Money } from "@merqo/ui";
import {
  Button,
  Input,
  Label,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@merqo/ui/primitives";

import { formatOptions } from "@/lib/utils";
import type { useCart } from "@/hooks/use-cart";
import type { CartItem } from "@/lib/types";
import { DiscountCodeField, type AppliedDiscount } from "./discount-code-field";

export type CheckoutFormValues = {
  customerName: string;
};

/**
 * Where focus lands when the checkout sheet opens. With a mouse or keyboard
 * it goes to the name field, the one thing the sheet asks for. On a touch
 * screen that would raise the keyboard over the order and the button before
 * the customer has read either, so focus goes to the sheet itself and the
 * keyboard waits for a tap.
 */
function focusCheckoutSheet(event: Event) {
  event.preventDefault();
  const touch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const target = touch
    ? event.currentTarget
    : document.getElementById("customerName");
  if (target instanceof HTMLElement) target.focus();
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: ReturnType<typeof useCart>["entries"];
  hasItems: boolean;
  priced: boolean;
  total: number;
  boothCode: string;
  subtotal: number;
  discount: AppliedDiscount | null;
  cartItems: readonly CartItem[];
  onDiscountChange: (applied: AppliedDiscount | null) => void;
  discountError: string | null;
  onDismissDiscountError: () => void;
  paysInPerson: boolean;
  closed: boolean;
  submitting: boolean;
  submitError: string | null;
  confirmLabel: string;
  onSubmit: (event?: React.BaseSyntheticEvent) => Promise<void>;
  register: UseFormRegister<CheckoutFormValues>;
  errors: FieldErrors<CheckoutFormValues>;
}

export function CheckoutSheet({
  open,
  onOpenChange,
  entries: cartEntries,
  hasItems,
  priced: cartPriced,
  total,
  boothCode,
  subtotal,
  discount,
  cartItems,
  onDiscountChange,
  discountError,
  onDismissDiscountError,
  paysInPerson,
  closed,
  submitting,
  submitError,
  confirmLabel,
  onSubmit,
  register,
  errors,
}: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="mx-auto flex max-h-[85dvh] w-full max-w-lg flex-col gap-0 overflow-hidden rounded-t-2xl p-0"
        onOpenAutoFocus={focusCheckoutSheet}
      >
        <SheetHeader className="shrink-0 gap-1 px-4 pt-5 pb-3">
          <SheetTitle className="font-display text-xl font-semibold">
            Your order
          </SheetTitle>
          <SheetDescription className="sr-only">
            Check your order and add a name for pickup.
          </SheetDescription>
        </SheetHeader>

        {hasItems && (
          <>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pb-3">
              {cartEntries.map(([key, item]) => {
                const options = formatOptions(item.options);
                return (
                  <div
                    key={key}
                    className="flex items-baseline justify-between gap-3 text-base"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {item.quantity > 1 && (
                        <span className="font-mono font-semibold">
                          {item.quantity}×{" "}
                        </span>
                      )}
                      {item.name}
                      {options && (
                        <span className="block truncate text-sm text-muted-foreground">
                          {options}
                        </span>
                      )}
                    </span>
                    {item.price_cents !== null &&
                      item.price_cents !== undefined && (
                        <span className="shrink-0 font-mono text-muted-foreground">
                          <Money cents={item.price_cents * item.quantity} />
                        </span>
                      )}
                  </div>
                );
              })}
            </div>
            {cartPriced && (
              <>
                <DiscountCodeField
                  boothCode={boothCode}
                  subtotalCents={subtotal}
                  lines={cartItems}
                  applied={discount}
                  disabled={submitting}
                  onChange={onDiscountChange}
                  recheckError={discountError}
                  onDismissRecheckError={onDismissDiscountError}
                />
                <div className="perforation shrink-0" />
                <div className="shrink-0 px-4 py-3">
                  <div className="flex items-baseline justify-between">
                    <span className="text-base font-medium">Total</span>
                    <span className="font-mono text-lg font-semibold">
                      <Money cents={total} />
                    </span>
                  </div>
                  {paysInPerson && total > 0 && (
                    <p className="text-sm text-muted-foreground">
                      Pay at the counter when you collect.
                    </p>
                  )}
                </div>
              </>
            )}
          </>
        )}
        <div className="perforation shrink-0" />

        <form
          onSubmit={onSubmit}
          className="flex shrink-0 flex-col gap-4 px-4 pt-3"
        >
          <section className="space-y-2">
            <Label htmlFor="customerName" className="text-sm font-medium">
              Name for pickup
            </Label>
            <Input
              id="customerName"
              className="h-12 rounded-xl text-base"
              aria-invalid={!!errors.customerName}
              aria-describedby={
                errors.customerName
                  ? "customerName-error customerName-hint"
                  : "customerName-hint"
              }
              {...register("customerName")}
            />
            {errors.customerName && (
              <p
                id="customerName-error"
                className="text-sm font-medium text-destructive"
              >
                {errors.customerName.message}
              </p>
            )}
            <p
              id="customerName-hint"
              className="text-sm leading-snug text-muted-foreground"
            >
              We&apos;ll call this out when it&apos;s ready.{" "}
              <Link href="/legal/privacy" className="underline">
                Privacy Policy
              </Link>
            </p>
          </section>

          <SheetFooter className="gap-2 px-0 pt-0 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {submitError && (
              <p
                role="alert"
                className="rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-base font-medium text-destructive"
              >
                {submitError}
              </p>
            )}
            <Button
              type="submit"
              size="lg"
              className="h-14 w-full rounded-xl text-base font-semibold"
              disabled={submitting || !hasItems || closed}
            >
              {confirmLabel}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
