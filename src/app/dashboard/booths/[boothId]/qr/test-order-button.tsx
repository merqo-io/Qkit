"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@merqo/ui/primitives";

import { useAsyncAction } from "@/hooks/use-async-action";
import { placeTestOrder } from "./place-test-order";

/** Drops a free order on the vendor's own board so they can see it arrive. */
export function TestOrderButton({ boothId }: { boothId: string }) {
  const router = useRouter();
  const { pending, run } = useAsyncAction("Could not place the test order");

  function place() {
    void run(async () => {
      const res = await placeTestOrder(boothId);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      toast.success(`Test order ${res.orderNumber} is on your board`);
      router.refresh();
    });
  }

  return (
    <Button
      type="button"
      size="lg"
      className="h-12 w-full rounded-xl"
      disabled={pending}
      onClick={place}
    >
      {pending ? "Placing..." : "Place a free test order"}
    </Button>
  );
}
