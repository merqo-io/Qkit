"use client";

import { useEffect, useRef } from "react";

/**
 * Runs `onReconnect` the moment the phone regains a network or the tab comes
 * back to the front, so the page does not sit on stale state until the next
 * poll tick. Customers at event sites lose signal for stretches and a delay of
 * up to the poll interval after it returns reads as the page being stuck.
 */
export function useReconnect(onReconnect: () => void, enabled = true): void {
  const latest = useRef(onReconnect);
  useEffect(() => {
    latest.current = onReconnect;
  });

  useEffect(() => {
    if (!enabled) return;
    const onOnline = () => latest.current();
    const onVisible = () => {
      if (document.visibilityState === "visible") latest.current();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled]);
}
