"use client";

import { Volume2 } from "lucide-react";
import { Button } from "@merqo/ui/primitives";
import { unlockAudio } from "@/lib/order-alerts";
import { useOrderAlertsContext } from "./new-order-alerts-context";

/** Shown only while the vendor's sound is on and the browser is still muting it. */
export function BoardSoundChip({ soundOn }: { soundOn: boolean }) {
  const { soundSuspended } = useOrderAlertsContext();
  if (!soundOn || !soundSuspended) return null;
  return (
    <Button
      type="button"
      variant="outline"
      className="mb-4 min-h-11 rounded-full"
      onClick={unlockAudio}
    >
      <Volume2 className="size-4" aria-hidden /> Enable sound
    </Button>
  );
}
