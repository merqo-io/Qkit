import { CustomerTelegramConnect } from "@merqo/ui";
import { mintCustomerConnectToken } from "@/lib/merqo/customer-notify";

/**
 * Server component, same shape as EarnLink: mints a single-order-scoped
 * Telegram connect token from merqo and renders the shared deep-link button,
 * or nothing on any mint failure: a merqo outage must never break the
 * order-status page. The disclosure text below is a one-line preview only;
 * the full consent copy lives in merqo's own connect flow, never restated
 * or diverged from here.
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
    "qkit",
    `qkit:${orderId}`,
  );

  return (
    <CustomerTelegramConnect
      deepLink={connect?.deep_link}
      linkLabel="Get notified on Telegram when it's ready →"
      disclosure="We'll message you on Telegram when your order is ready, and about other Merqo services you use. No marketing. You can block the bot any time. See Merqo's disclosure page."
    />
  );
}
