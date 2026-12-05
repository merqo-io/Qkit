import {
  getCustomerConnectStatus,
  mintCustomerConnectToken,
} from "@/lib/merqo/customer-notify";
import { TelegramRow } from "./telegram-row";

/**
 * Server component, same shape as EarnLink: mints a single-order-scoped
 * Telegram connect token from merqo, reads whether the customer already
 * connected, and renders the Telegram row of the alert sheet, or nothing on
 * any mint failure: a merqo outage must never break the order-status page.
 * The shared button owns the deep-link scheme check; only strings cross into
 * the client row because @merqo/ui is a client module. The disclosure text is
 * a one-line preview only; the full consent copy lives in merqo's own connect
 * flow, never restated or diverged from here.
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
  const notifyRef = `qkit:${orderId}`;
  const [connect, connected] = await Promise.all([
    mintCustomerConnectToken(vendorId, "QKit", notifyRef),
    getCustomerConnectStatus(vendorId, notifyRef),
  ]);
  if (!connect?.deep_link) return null;

  return (
    <TelegramRow
      deepLink={connect.deep_link}
      initialConnected={connected === true}
      boothId={boothId}
      orderNumber={orderNumber}
      token={token}
    />
  );
}
