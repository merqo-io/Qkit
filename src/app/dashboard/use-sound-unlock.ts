"use client";

import { useEffect, useState } from "react";
import {
  isAudioSuspended,
  resumeAudio,
  unlockAudio,
  watchAudioState,
} from "@/lib/order-alerts";

// Browsers hold sound back after a load until the vendor touches the page, so
// the first gesture anywhere on the dashboard unlocks it.
export function useSoundUnlock(): boolean {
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
    // The browser can suspend audio on its own (screen lock, a call). Ask for
    // it back straight away; where that needs a gesture, the next tap does it.
    const wake = () => {
      resumeAudio();
      sync();
    };
    const onVisibility = () => {
      if (!document.hidden) wake();
    };
    const unwatch = watchAudioState(wake);
    document.addEventListener("visibilitychange", onVisibility);
    sync();
    return () => {
      clearTimeout(settle);
      unwatch();
      document.removeEventListener("visibilitychange", onVisibility);
      listen(false);
    };
  }, []);
  return suspended;
}
