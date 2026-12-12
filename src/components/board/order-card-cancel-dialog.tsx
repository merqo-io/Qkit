"use client";

import { ConfirmDialog } from "@merqo/ui";

/**
 * Opened from the ticket's "more" menu. One wording for every order, including
 * an auto-completed one: cancelOrder accepts that case specifically (the
 * auto-clear sweep can beat a vendor's own cancel tap).
 */
export function CancelOrderDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => Promise<void>;
}) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Cancel order?"
      description="The customer sees it as cancelled."
      confirmLabel="Yes, cancel"
      cancelLabel="Go back"
      variant="destructive"
      errorMessage="Could not cancel the order. Try again."
      onConfirm={onConfirm}
    />
  );
}
