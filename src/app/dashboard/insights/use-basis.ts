"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { Basis } from "@/lib/insights/day-summary";

/** Browser-local so the choice survives reloads without a server round trip or a profile column. */
const KEY = "qkit.insights.basis";
const EVENT = "qkit-insights-basis";
const DEFAULT: Basis = "last-day-out";

function read(): Basis {
  try {
    return window.localStorage.getItem(KEY) === "same-weekday"
      ? "same-weekday"
      : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

export function useBasis(): [Basis, () => void] {
  const basis = useSyncExternalStore(subscribe, read, () => DEFAULT);
  const toggle = useCallback(() => {
    const next: Basis = read() === DEFAULT ? "same-weekday" : DEFAULT;
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      return;
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [basis, toggle];
}
