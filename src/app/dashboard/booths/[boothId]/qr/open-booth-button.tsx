"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@merqo/ui/primitives";

import { useAsyncAction } from "@/hooks/use-async-action";
import { toggleBoothActive } from "../../actions";

/** Opens the booth for orders through the same action as the board's switch, so plan caps apply. */
export function OpenBoothButton({ boothId }: { boothId: string }) {
  const router = useRouter();
  const { pending, run } = useAsyncAction("Could not open the booth");

  function open() {
    void run(async () => {
      const res = await toggleBoothActive(boothId, true);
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
      onClick={open}
    >
      {pending ? "Opening..." : "Open for orders"}
    </Button>
  );
}
