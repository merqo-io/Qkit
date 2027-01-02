"use client";

import { useState } from "react";
import { usePolling } from "@merqo/ui";

import { elapsedLabel } from "@/lib/orders";

/**
 * "3 min ago" under the booth's name on a live order. Not useNow(), which reads
 * the clock during render and so differs between server and browser.
 */
export function PlacedAgo({ placedAt }: { placedAt: string }) {
  const [nowMs, setNowMs] = useState<number | null>(null);
  usePolling(() => setNowMs(Date.now()), { intervalMs: 30_000, enabled: true });
  if (nowMs === null) return null;
  return (
    <p className="text-sm text-muted-foreground">
      {elapsedLabel(nowMs - Date.parse(placedAt))}
    </p>
  );
}
