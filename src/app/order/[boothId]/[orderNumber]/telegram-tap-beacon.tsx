"use client";

import { useEffect, useRef } from "react";
import { recordReadyTap } from "./tap-actions";

/**
 * Counts one tap when the customer arrives from the Telegram ready message
 * (`src=tg`). Runs in the browser so Telegram's link-preview fetch and other
 * bots, which never run JS, are not counted; the param is then stripped so a
 * reload does not count again.
 */
export function TelegramTapBeacon({
  boothId,
  orderNumber,
  token,
}: {
  boothId: string;
  orderNumber: string;
  token: string;
}) {
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete("src");
    window.history.replaceState(window.history.state, "", url);
    void recordReadyTap(boothId, orderNumber, token).catch(() => {});
  }, [boothId, orderNumber, token]);
  return null;
}
