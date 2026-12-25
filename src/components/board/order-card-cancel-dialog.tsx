"use client";

import { ConfirmDialog } from "@merqo/ui";

/**
 * Opened from the ticket's "more" menu. One wording for every order, including
 * an auto-completed one: cancelOrder accepts that case specifically (the
 * auto-clear sweep can beat a vendor's own cancel tap). A claimed payment adds
 * a warning, since qkit has no way to send money back.
 */
export function CancelOrderDialog({
  open,
  onOpenChange,
  paymentClaimed,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paymentClaimed: boolean;
  onConfirm: () => Promise<void>;
}) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Cancel order?"
      description={
        paymentClaimed
          ? "The customer sees it as cancelled. The customer says they paid. Check your payment app first: cancelling does not refund them."
          : "The customer sees it as cancelled."
      }
      confirmLabel="Yes, cancel"
      cancelLabel="Go back"
      variant="destructive"
      errorMessage="Could not cancel the order. Try again."
      onConfirm={onConfirm}
    />
  );
}
