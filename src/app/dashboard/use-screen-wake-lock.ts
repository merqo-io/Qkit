"use client";

import { useEffect } from "react";

// Keeps the screen on while the caller is mounted and the page is visible.
export function useScreenWakeLock(): void {
  useEffect(() => {
    // Missing on older iOS and insecure contexts, whatever the DOM types say.
    const { wakeLock }: Partial<Pick<Navigator, "wakeLock">> = navigator;
    if (!wakeLock) return;

    let lock: WakeLockSentinel | null = null;
    let pending = false;
    let again = false;
    let gone = false;

    const drop = (sentinel: WakeLockSentinel) => {
      sentinel.release().catch(() => {});
    };
    const onGesture = () => void acquire();
    const listen = (on: boolean) => {
      for (const type of ["pointerup", "keydown"]) {
        if (on) document.addEventListener(type, onGesture, true);
        else document.removeEventListener(type, onGesture, true);
      }
    };

    async function acquire() {
      if (!wakeLock || gone || lock || document.hidden) return;
      if (pending) {
        again = true;
        return;
      }
      pending = true;
      try {
        const sentinel = await wakeLock.request("screen");
        if (gone || document.hidden || sentinel.released) {
          drop(sentinel);
          if (!gone) listen(true);
          return;
        }
        lock = sentinel;
        listen(false);
        // The system can take the lock back, e.g. when the page is hidden.
        sentinel.addEventListener("release", () => {
          if (lock !== sentinel) return;
          lock = null;
          if (!gone) listen(true);
        });
      } catch {
        // Refused (low battery, or Safari wanting a gesture).
        if (!gone) listen(true);
      } finally {
        pending = false;
        // A request refused because the page was hidden must not eat the return.
        if (again) {
          again = false;
          void acquire();
        }
      }
    }

    const onVisibility = () => void acquire();
    document.addEventListener("visibilitychange", onVisibility);
    void acquire();

    return () => {
      gone = true;
      listen(false);
      document.removeEventListener("visibilitychange", onVisibility);
      if (lock) drop(lock);
      lock = null;
    };
  }, []);
}
