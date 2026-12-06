"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { toast } from "sonner";
import type { PaymentStatus } from "@/lib/types";
import { usePolling } from "@merqo/ui";
import { Button } from "@merqo/ui/primitives";
import { goToPay } from "@/lib/go-to-pay";
import { useAsyncAction } from "@/hooks/use-async-action";
import { unclaimPayment, getPaymentStatus } from "./payment-actions";
import { useReconnect } from "./use-reconnect";

const POLL_MS = 5000;

export function PayPanel({
  boothId,
  orderNumber,
  token,
  initialStatus,
}: {
  boothId: string;
  orderNumber: string;
  token: string;
  initialStatus: PaymentStatus;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<PaymentStatus>(initialStatus);
  const { pending: busy, run } = useAsyncAction();

  // Poll until the vendor confirms (terminal for payment), so a "Confirm
  // payment" tap on the board reflects on the customer's page — same poll-only
  // approach the order-status poller uses (realtime is flaky on customer
  // devices). The shared hook pauses while the tab is hidden.
  const poll = useCallback(async () => {
    let next: PaymentStatus | null;
    try {
      next = await getPaymentStatus(boothId, orderNumber, token);
    } catch {
      // Any failed check is ignored, whatever the cause: the last known state
      // stays and the next tick or reconnect asks again.
      return;
    }
    if (next && next !== status) {
      setStatus(next);
      if (next === "pending") goToPay(boothId, token);
      else router.refresh();
    }
  }, [boothId, orderNumber, token, status, router]);
  const polling = status !== "confirmed" && status !== "not_required";
  usePolling(poll, { intervalMs: POLL_MS, enabled: polling });
  useReconnect(() => void poll(), polling);

  if (status === "not_required") return null;

  // Vendor confirmed receipt — show a clear, persistent paid state.
  if (status === "confirmed") {
    return (
      <section
        role="status"
        aria-live="polite"
        className="flex flex-col items-center gap-2 px-6 py-6 text-center"
      >
        <span className="flex size-11 items-center justify-center rounded-full bg-success/15 text-success">
          <Check className="size-6" />
        </span>
        <p className="font-display text-lg font-semibold text-success">
          Payment confirmed
        </p>
        <p className="text-base text-muted-foreground">
          The stall has confirmed your payment.
        </p>
      </section>
    );
  }

  function unclaim() {
    return run(async () => {
      const res = await unclaimPayment(boothId, orderNumber, token);
      if (res.success) {
        setStatus("pending");
        goToPay(boothId, token);
      } else toast.error(res.error);
    });
  }

  // The redirect guard on page.tsx sends a still-"pending" order to /pay
  // instead of rendering here, so "claimed" is the only non-terminal status
  // this component ever needs to render past the early returns above.
  if (status === "claimed") {
    return (
      <section className="space-y-4 px-6 py-5">
        <div className="space-y-2 text-center">
          <p
            role="status"
            aria-live="polite"
            className="text-base font-semibold text-warning"
          >
            Payment sent. The stall is checking it.
          </p>
          <Button
            type="button"
            variant="link"
            onClick={unclaim}
            disabled={busy}
            className="min-h-11 px-3 text-muted-foreground hover:text-foreground"
          >
            Tapped by mistake? Undo
          </Button>
        </div>
      </section>
    );
  }

  return null;
}
