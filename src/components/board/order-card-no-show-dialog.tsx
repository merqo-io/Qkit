"use client";

import { ConfirmDialog } from "@merqo/ui";

/**
 * Confirms marking a Ready order as not collected. It cancels the order, so it
 * gets the same destructive confirm as Cancel order rather than an instant tap.
 * The menu hides it once a payment is in play, so the claimed warning is for a
 * claim that lands while the dialog is open; the server refuses that no-show.
 */
export function NoShowDialog({
  open,
  onOpenChange,
  number,
  paymentClaimed,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  number: string | null;
  paymentClaimed: boolean;
  onConfirm: () => Promise<void>;
}) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Order #${number} not collected?`}
      description={
        paymentClaimed
          ? "The customer says they paid, so this order can't be marked as not collected. Check your payment app first."
          : "This cancels the order and counts it as a no-show. This can't be undone."
      }
      confirmLabel="Mark not collected"
      cancelLabel="Keep order"
      variant="destructive"
      errorMessage="Could not mark the order as not collected. Try again."
      onConfirm={onConfirm}
    />
  );
}
