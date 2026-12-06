import { TelegramRow } from "./telegram-row";

/**
 * The Telegram row of the alert sheet. The page reads whether the customer
 * already connected (it also needs that for the alert pill) and passes it in;
 * when merqo is unreachable the page leaves this out, because a merqo outage
 * must never break the order-status page. No connect token is minted here; the
 * row's link goes through the telegram route so each tap gets a fresh one. A
 * mint can still fail at tap time (for example the bot username unset in
 * merqo), which the route turns into a redirect back to this page. The
 * disclosure text is a one-line preview only; the full consent copy lives in
 * merqo's own connect flow, never restated or diverged from here.
 */
export function TelegramConnect({
  connected,
  boothId,
  orderNumber,
  token,
}: {
  connected: boolean;
  boothId: string;
  orderNumber: string;
  token: string;
}) {
  return (
    <TelegramRow
      initialConnected={connected}
      boothId={boothId}
      orderNumber={orderNumber}
      token={token}
    />
  );
}
