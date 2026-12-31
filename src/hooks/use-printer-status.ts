"use client";

import { useEffect, useRef, useState } from "react";
import { usePolling } from "@merqo/ui";

type PrinterSummary = {
  displayName: string;
  connector?: string;
  state: "online" | "offline" | "not_set_up";
  hardwareVerified: boolean;
};

export type PrinterStatusView =
  | { kind: "loading" }
  | { kind: "unreachable" }
  | { kind: "unconfigured" }
  | { kind: "not_entitled" }
  | { kind: "none"; manageUrl: string | null }
  | { kind: "printer"; printer: PrinterSummary; manageUrl: string | null };

const REFRESH_MS = 30_000;

type StatusBody = {
  reachable?: boolean;
  configured?: boolean;
  entitled?: boolean;
  manage_url?: string | null;
  printer?: {
    display_name: string;
    connector: string;
    state: "online" | "offline" | "not_set_up";
    hardware_verified: boolean;
  } | null;
};

// The server keeps only http(s) links. Checked again here so a value from
// any other source can never become an href.
function httpUrlOrNull(value: unknown): string | null {
  return typeof value === "string" && /^https?:\/\//i.test(value)
    ? value
    : null;
}

/**
 * Reads a booth's printer from printkit, which owns that fact for every kind
 * of printer -- a cloud printer, a 4G printer and a Bluetooth bridge all
 * report the same way. The call goes through qkit's own route handler so the
 * printkit secret never reaches the browser.
 *
 * `manageUrl` is the printkit page for this booth's printer, as printkit
 * names it, or null when printkit named none.
 */
export async function readPrinterStatus(
  boothId: string,
  signal?: AbortSignal,
): Promise<PrinterStatusView> {
  try {
    const response = await fetch(
      `/api/printkit/printer-status?booth=${encodeURIComponent(boothId)}`,
      { cache: "no-store", signal },
    );
    if (!response.ok) throw new Error(String(response.status));

    const body = (await response.json()) as StatusBody;

    if (!body.reachable) {
      if (body.configured === false) return { kind: "unconfigured" };
      if (body.entitled === false) return { kind: "not_entitled" };
      return { kind: "unreachable" };
    }
    const manageUrl = httpUrlOrNull(body.manage_url);
    return body.printer
      ? {
          kind: "printer",
          printer: {
            displayName: body.printer.display_name,
            connector: body.printer.connector,
            state: body.printer.state,
            hardwareVerified: body.printer.hardware_verified,
          },
          manageUrl,
        }
      : { kind: "none", manageUrl };
  } catch {
    return { kind: "unreachable" };
  }
}

export function usePrinterStatus(boothId?: string | null): PrinterStatusView {
  // Each answer is stored with the booth it was asked for, so one that lands
  // after the booth changed is ignored and the new booth starts at loading.
  const [answer, setAnswer] = useState<{
    boothId: string;
    view: PrinterStatusView;
  } | null>(null);

  // The poller skips a tick while the previous one is pending, so a slow
  // answer for the old booth would stall the new booth's first read. The
  // overlap guard is kept here, per booth, instead.
  const inFlightFor = useRef<string | null>(null);
  const lastAsked = useRef<string | null>(null);
  const currentBooth = useRef(boothId);
  useEffect(() => {
    currentBooth.current = boothId;
  }, [boothId]);

  const read = async (boothId: string) => {
    const view = await readPrinterStatus(boothId);
    if (currentBooth.current === boothId) setAnswer({ boothId, view });
  };

  const tick = () => {
    if (!boothId) return;
    lastAsked.current = boothId;
    if (inFlightFor.current === boothId) return;
    inFlightFor.current = boothId;
    void read(boothId).finally(() => {
      if (inFlightFor.current === boothId) inFlightFor.current = null;
    });
  };

  usePolling(tick, {
    intervalMs: REFRESH_MS,
    enabled: Boolean(boothId),
    refetchOnFocus: true,
  });

  // The poller restarts only when it is switched on or off, so a booth that
  // changes while polling stays on needs its own first read.
  useEffect(() => {
    if (boothId && lastAsked.current && lastAsked.current !== boothId) tick();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on a booth change only; tick reads current refs
  }, [boothId]);

  // An unsaved booth has nothing to ask about, so that case is derived here
  // rather than written into state from an effect.
  if (!boothId) return { kind: "none", manageUrl: null };
  return answer?.boothId === boothId ? answer.view : { kind: "loading" };
}
