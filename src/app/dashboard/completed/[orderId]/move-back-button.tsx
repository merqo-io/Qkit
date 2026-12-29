"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Undo2 } from "lucide-react";
import { Button } from "@merqo/ui/primitives";
import { revertOrderAdvance } from "../../order-advance-actions";
import type { PaymentStatus } from "@/lib/types";

/** Brings an order completed by mistake back to the board's Ready stage. */
export function MoveBackButton({
  orderId,
  paymentStatus,
}: {
  orderId: string;
  paymentStatus: PaymentStatus;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();

  async function moveBack() {
    setSaving(true);
    try {
      const res = await revertOrderAdvance(
        orderId,
        "ready",
        "completed",
        paymentStatus,
      );
      if (!res.success) toast.error(res.error);
      else startRefresh(() => router.refresh());
    } catch {
      toast.error("Could not reach the server. Check your connection.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      className="mb-4 min-h-11"
      onClick={() => void moveBack()}
      disabled={saving || refreshing}
    >
      <Undo2 className="size-4" aria-hidden="true" />
      Move back to ready
    </Button>
  );
}
