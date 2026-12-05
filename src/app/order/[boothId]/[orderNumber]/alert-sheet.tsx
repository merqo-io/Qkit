"use client";

import { useState, type ReactNode } from "react";
import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@merqo/ui/primitives";
import { Bell, BellRing, Check } from "lucide-react";
import Link from "next/link";

import { isNotifySupported } from "@/lib/order-alerts";
import { EmailRow } from "./email-row";
import { ALERT_COPY } from "./order-status-copy";

interface Props {
  armed: boolean;
  permission: NotificationPermission | null;
  requesting: boolean;
  onEnable: () => void;
  // The Telegram row, built on the server because it mints a connect token.
  telegramRow?: ReactNode;
  // The one-off ready email; `available` is false when Resend is not configured.
  email?: {
    available: boolean;
    boothId: string;
    orderNumber: string;
    token: string;
  };
}

function browserHint(
  permission: NotificationPermission | null,
  popupWorks: boolean,
): string {
  if (permission === "denied") return ALERT_COPY.browserBlocked;
  return popupWorks ? ALERT_COPY.browserHintPopup : ALERT_COPY.browserHint;
}

function BrowserRowAction({
  browserOn,
  soundOnly,
  requesting,
  onEnable,
}: {
  browserOn: boolean;
  soundOnly: boolean;
  requesting: boolean;
  onEnable: () => void;
}) {
  if (browserOn) {
    return (
      <span className="inline-flex min-h-11 items-center gap-1.5 text-base font-medium text-primary">
        <Check className="size-4" aria-hidden="true" />
        {ALERT_COPY.browserOn}
      </span>
    );
  }
  if (soundOnly) {
    return (
      <span className="inline-flex min-h-11 items-center text-base font-medium text-muted-foreground">
        {ALERT_COPY.browserSoundOnly}
      </span>
    );
  }
  return (
    <Button
      type="button"
      variant="outline"
      onClick={onEnable}
      disabled={requesting}
      className="min-h-11 rounded-full text-base border-primary/40 bg-primary/[0.04] px-4 text-primary hover:bg-primary/10"
    >
      {requesting ? ALERT_COPY.pillBusy : ALERT_COPY.browserTurnOn}
    </Button>
  );
}

/**
 * The one action on the ticket: a pill that opens a sheet of ways to be told
 * when the order is ready. It is offered even where notifications are not
 * supported (iOS Safari), because the tap is also what unlocks sound. Once a
 * channel is on the pill says so, so the customer sees the tap worked.
 */
export function AlertSheet({
  armed,
  permission,
  requesting,
  onEnable,
  telegramRow,
  email,
}: Props) {
  const [open, setOpen] = useState(false);
  const [showHow, setShowHow] = useState(false);
  const denied = permission === "denied";
  const browserOn = !denied && (armed || permission === "granted");
  // Blocked notifications still leave the chime and title flash armed.
  const soundOnly = denied && armed;
  let pillLabel: string = ALERT_COPY.pill;
  if (browserOn) pillLabel = ALERT_COPY.pillOn;
  else if (soundOnly) pillLabel = ALERT_COPY.pillSoundOnly;
  const popupWorks = isNotifySupported() && permission === "granted";

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="mx-auto min-h-11 rounded-full text-base border-primary/40 bg-primary/[0.04] px-4 text-primary hover:bg-primary/10"
        >
          {browserOn ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <Bell className="size-4" aria-hidden="true" />
          )}
          {pillLabel}
        </Button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        className="mx-auto flex max-h-[85dvh] w-full max-w-lg flex-col gap-0 overflow-y-auto rounded-t-2xl p-0"
      >
        <SheetHeader className="shrink-0 gap-1 pt-5 pb-3">
          <SheetTitle className="font-display text-xl font-semibold">
            {ALERT_COPY.title}
          </SheetTitle>
          <SheetDescription className="sr-only">
            {ALERT_COPY.description}
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-2.5 px-4 pb-2">
          <div className="flex items-center gap-3 rounded-xl border border-border bg-background p-3">
            <BellRing
              className="size-5 shrink-0 text-primary"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 text-left">
              <p className="text-base font-medium">{ALERT_COPY.browserTitle}</p>
              <p className="text-base text-muted-foreground">
                {browserHint(permission, popupWorks)}
              </p>
            </div>
            <BrowserRowAction
              browserOn={browserOn}
              soundOnly={soundOnly}
              requesting={requesting}
              onEnable={onEnable}
            />
          </div>

          {telegramRow}

          {email?.available && (
            <EmailRow
              boothId={email.boothId}
              orderNumber={email.orderNumber}
              token={email.token}
            />
          )}
        </div>

        <div className="space-y-2 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-base text-muted-foreground">
          <p className="flex items-center justify-center">
            <button
              type="button"
              aria-expanded={showHow}
              aria-controls="alert-how-panel"
              onClick={() => setShowHow((v) => !v)}
              className="min-h-11 px-2 underline underline-offset-4"
            >
              {ALERT_COPY.howTitle}
            </button>
            <span aria-hidden="true">·</span>
            <Link
              href="/legal/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center px-2 underline underline-offset-4"
            >
              {ALERT_COPY.privacy}
            </Link>
          </p>
          {showHow && (
            <p id="alert-how-panel" className="text-balance">
              {ALERT_COPY.howBody}
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
