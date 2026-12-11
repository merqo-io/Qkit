"use client";

import { ConfirmDialog } from "@merqo/ui";

/**
 * Confirms marking a Ready order as not collected. It cancels the order, so it
 * gets the same destructive confirm as Cancel order rather than an instant tap.
 */
export function NoShowDialog({
  open,
  onOpenChange,
  number,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  number: string | null;
  onConfirm: () => Promise<void>;
}) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Order #${number} not collected?`}
      description="This cancels the order and counts it as a no-show. This can't be undone."
      confirmLabel="Mark not collected"
      cancelLabel="Keep order"
      variant="destructive"
      errorMessage="Could not mark the order as not collected. Try again."
      onConfirm={onConfirm}
    />
  );
}
