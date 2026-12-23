"use client";

import { useEffect, useState } from "react";
import { Volume2 } from "lucide-react";
import { Button } from "@merqo/ui/primitives";
import {
  isAudioSuspended,
  unlockAudio,
  watchAudioState,
} from "@/lib/order-alerts";

// Browsers hold sound back after a load until the vendor touches the page, so
// the first gesture anywhere on the board unlocks it.
function useGestureUnlock(): boolean {
  const [suspended, setSuspended] = useState(false);
  useEffect(() => {
    let pressed = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const press = () => {
      pressed = true;
      unlockAudio();
    };
    // iOS counts a touch as a gesture when the finger lifts, not when it lands.
    const release = () => {
      pressed = false;
      unlockAudio();
      // After the click this release produces.
      settle = setTimeout(sync, 0);
    };
    const events = [
      ["pointerdown", press],
      ["pointerup", release],
      ["pointercancel", release],
      ["keydown", unlockAudio],
    ] as const;
    const listen = (on: boolean) => {
      for (const [type, handler] of events) {
        if (on) document.addEventListener(type, handler, true);
        else document.removeEventListener(type, handler, true);
      }
    };
    // Held while a finger is down: removing the chip then would move the board
    // under it and the tap would miss.
    function sync() {
      if (pressed) return;
      const now = isAudioSuspended();
      setSuspended(now);
      listen(now);
    }
    const unwatch = watchAudioState(sync);
    sync();
    return () => {
      clearTimeout(settle);
      unwatch();
      listen(false);
    };
  }, []);
  return suspended;
}

/** Shown only while the vendor's sound is on and the browser is still muting it. */
export function BoardSoundChip({ soundOn }: { soundOn: boolean }) {
  const suspended = useGestureUnlock();
  if (!soundOn || !suspended) return null;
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
