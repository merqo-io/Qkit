import { getCustomerConnectStatus } from "@/lib/merqo/customer-notify";
import { TelegramRow } from "./telegram-row";

/**
 * Server component, same shape as EarnLink: reads whether the customer already
 * connected and renders the Telegram row of the alert sheet, or nothing when
 * merqo is unreachable: a merqo outage must never break the order-status page.
 * No connect token is minted here; the row's link goes through the telegram
 * route so each tap gets a fresh one. A mint can still fail at tap time (for
 * example the bot username unset in merqo), which the route turns into a
 * redirect back to this page. The disclosure text is a one-line preview only;
 * the full consent copy lives in merqo's own connect flow, never restated or
 * diverged from here.
 */
export async function TelegramConnect({
  orderId,
  vendorId,
  boothId,
  orderNumber,
  token,
}: {
  orderId: string;
  vendorId: string;
  boothId: string;
  orderNumber: string;
  token: string;
}) {
  const connected = await getCustomerConnectStatus(vendorId, `qkit:${orderId}`);
  if (connected === null) return null;

  return (
    <TelegramRow
      initialConnected={connected}
      boothId={boothId}
      orderNumber={orderNumber}
      token={token}
    />
  );
}
