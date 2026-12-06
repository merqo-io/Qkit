"use client";

import { useEffect, useRef } from "react";

/**
 * Runs `onReconnect` the moment the phone regains a network, so the page does
 * not sit on stale state until the next poll tick. Customers at event sites
 * lose signal for stretches and a delay of up to the poll interval after it
 * returns reads as the page being stuck. Tab visibility is left to
 * `usePolling`, which already ticks when the tab returns and guards against
 * overlapping runs; listening here too would poll twice.
 */
export function useReconnect(onReconnect: () => void, enabled = true): void {
  const latest = useRef(onReconnect);
  useEffect(() => {
    latest.current = onReconnect;
  });

  useEffect(() => {
    if (!enabled) return;
    const onOnline = () => latest.current();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [enabled]);
}
