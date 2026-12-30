import { getTelegramLinkStatus } from "@/lib/merqo/vendor-telegram";
import { TelegramCard } from "./telegram-card";

export async function TelegramAlerts({ vendorId }: { vendorId: string }) {
  return <TelegramCard linkStatus={await getTelegramLinkStatus(vendorId)} />;
}
