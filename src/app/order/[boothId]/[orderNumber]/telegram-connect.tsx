import { Send } from "lucide-react";
import { mintCustomerConnectToken } from "@/lib/merqo/customer-notify";
import { ALERT_COPY } from "./order-status-copy";

/**
 * Server component, same shape as EarnLink: mints a single-order-scoped
 * Telegram connect token from merqo and renders the Telegram row of the alert
 * sheet, or nothing on any mint failure: a merqo outage must never break the
 * order-status page. It is plain markup so it can be handed to the client
 * sheet as a prop. The disclosure text below is a one-line preview only; the
 * full consent copy lives in merqo's own connect flow, never restated or
 * diverged from here.
 */
export async function TelegramConnect({
  orderId,
  vendorId,
}: {
  orderId: string;
  vendorId: string;
}) {
  const connect = await mintCustomerConnectToken(
    vendorId,
    "QKit",
    `qkit:${orderId}`,
  );
  if (!connect?.deep_link) return null;

  return (
    <div className="space-y-2 rounded-xl border border-border bg-background p-3">
      <div className="flex items-center gap-3">
        <Send className="size-5 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-left">
          <p className="text-sm font-medium">{ALERT_COPY.telegramTitle}</p>
          <p className="text-xs text-muted-foreground">
            {ALERT_COPY.telegramHint}
          </p>
        </div>
        <a
          href={connect.deep_link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center rounded-full border border-primary/40 bg-primary/[0.04] px-4 text-sm font-medium text-primary hover:bg-primary/10"
        >
          {ALERT_COPY.telegramConnect}
        </a>
      </div>
      <p className="text-xs text-muted-foreground">
        We&apos;ll message you on Telegram when your order is ready, and about
        other merqo services you use. No marketing. You can block the bot any
        time. See merqo&apos;s disclosure page.
      </p>
    </div>
  );
}
