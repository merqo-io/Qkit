"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePolling } from "@merqo/ui";

import {
  readPrinterStatus,
  type PrinterStatusView,
} from "./use-printer-status";

// PrintKit's rate limit is shared with real print calls, so no faster.
const REFRESH_MS = 60_000;
const TIMEOUT_MS = 15_000;
const KEEP_GOOD_MS = 150_000;

/** Each booth's printer, in the order asked, for a view of several booths. */
export function useBoothPrinters(boothIds: string[]): PrinterStatusView[] {
  const [views, setViews] = useState<Record<string, PrinterStatusView>>({});
  const inFlight = useRef(new Set<string>());
  const goodAt = useRef(new Map<string, number>());
  const inScope = useRef(new Set<string>());
  const mounted = useRef(false);

  const read = useCallback(async (boothId: string) => {
    if (inFlight.current.has(boothId)) return;
    inFlight.current.add(boothId);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const view = await readPrinterStatus(boothId, controller.signal);
    clearTimeout(timeout);
    inFlight.current.delete(boothId);
    if (!mounted.current) return;
    if (view.kind === "unreachable") {
      const last = goodAt.current.get(boothId);
      if (last !== undefined && Date.now() - last < KEEP_GOOD_MS) return;
    } else {
      goodAt.current.set(boothId, Date.now());
    }
    setViews((current) => ({ ...current, [boothId]: view }));
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  usePolling(
    () => {
      for (const id of boothIds) void read(id);
    },
    {
      intervalMs: REFRESH_MS,
      enabled: boothIds.length > 0,
      refetchOnFocus: true,
    },
  );

  // The poller does not restart when the set of booths changes.
  const key = boothIds.join(",");
  useEffect(() => {
    const ids = key ? key.split(",") : [];
    const added = ids.filter((id) => !inScope.current.has(id));
    inScope.current = new Set(ids);
    if (document.hidden) return;
    for (const id of added) void read(id);
  }, [key, read]);

  return boothIds.map((id) => views[id] ?? { kind: "loading" });
}
