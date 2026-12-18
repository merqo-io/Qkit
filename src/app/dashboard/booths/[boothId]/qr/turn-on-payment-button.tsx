"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@merqo/ui/primitives";

import { useAsyncAction } from "@/hooks/use-async-action";
import { turnOnBoothPayment } from "../../turn-on-booth-payment";

/** Flips this booth's Take payment switch after the vendor saved details in paykit. */
export function TurnOnPaymentButton({ boothId }: { boothId: string }) {
  const router = useRouter();
  const { pending, run } = useAsyncAction("Could not turn on payments");

  function turnOn() {
    void run(async () => {
      const res = await turnOnBoothPayment(boothId);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <Button
      type="button"
      className="min-h-11 rounded-lg"
      disabled={pending}
      onClick={turnOn}
    >
      {pending ? "Turning on..." : "Turn on payments"}
    </Button>
  );
}
