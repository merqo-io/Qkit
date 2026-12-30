"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@merqo/ui/primitives";
import { Check, Send } from "lucide-react";
import { ALERT_PILL_CLASS } from "./alert-pill-class";
import { ALERT_COPY } from "./order-status-copy";
import { readTelegramConnected } from "./telegram-status-actions";

// The customer leaves for Telegram and returns, so a focus or visibility event
// is the main refresh; the slow timer only covers a desktop where the tab
// never loses focus. Bounded so an abandoned open sheet stops asking merqo.
const POLL_MS = 6000;
const MAX_POLLS = 50;

const TELEGRAM_DISCLOSURE =
  "We'll message you on Telegram when your order is ready, and about other merqo services you use. No marketing. You can block the bot any time. See merqo's disclosure page.";

interface Props {
  initialConnected: boolean;
  boothId: string;
  orderNumber: string;
  token: string;
}

/**
 * The Telegram row of the alert sheet. It only mounts while the sheet is open,
 * so the refresh below runs only then, and stops once connected. Once the
 * order is ready the server action answers null and the state is left alone.
 * The connect link goes through the telegram route, which mints a fresh merqo
 * token on every tap; a token baked in at render expires after 30 minutes.
 */
export function TelegramRow({
  initialConnected,
  boothId,
  orderNumber,
  token,
}: Props) {
  const router = useRouter();
  const [connected, setConnected] = useState(initialConnected);

  useEffect(() => {
    if (connected) return;
    let cancelled = false;
    let polls = 0;
    let inFlight = false;
    const refresh = async () => {
      if (polls >= MAX_POLLS || inFlight) return;
      polls += 1;
      inFlight = true;
      try {
        const result = await readTelegramConnected(boothId, orderNumber, token);
        if (!cancelled && result === true) {
          setConnected(true);
          // The alert pill is server-fed; refresh so it reads "Alerts on".
          router.refresh();
        }
      } catch {
        // A failed check only means the row keeps showing Connect.
      } finally {
        inFlight = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(() => {
      if (polls >= MAX_POLLS) clearInterval(timer);
      else void refresh();
    }, POLL_MS);
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [connected, boothId, orderNumber, token, router]);

  return (
    <div className="space-y-1 rounded-xl border border-border bg-background p-3 [&_a]:text-base [&_p]:text-base">
      <div className="flex items-center gap-3">
        <Send className="size-5 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-left">
          <p className="text-base font-medium">{ALERT_COPY.telegramTitle}</p>
          <p className="text-base text-muted-foreground">
            {connected
              ? ALERT_COPY.telegramConnectedHint
              : ALERT_COPY.telegramHint}
          </p>
        </div>
        {connected ? (
          <span className="inline-flex min-h-11 items-center gap-1.5 text-base font-medium text-primary">
            <Check className="size-4" aria-hidden="true" />
            {ALERT_COPY.telegramConnected}
          </span>
        ) : (
          <Button asChild variant="outline" className={ALERT_PILL_CLASS}>
            <a
              target="_blank"
              rel="noreferrer"
              aria-label={ALERT_COPY.telegramConnectLabel}
              href={`/order/${encodeURIComponent(boothId)}/${encodeURIComponent(orderNumber)}/telegram?t=${encodeURIComponent(token)}`}
            >
              {ALERT_COPY.telegramConnect}
            </a>
          </Button>
        )}
      </div>
      {!connected && (
        <p className="text-left text-xs text-muted-foreground">
          {TELEGRAM_DISCLOSURE}
        </p>
      )}
    </div>
  );
}
