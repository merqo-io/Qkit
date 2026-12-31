"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { VendorTelegramSection } from "@merqo/ui";
import { Button } from "@merqo/ui/primitives";
import type { TelegramLinkStatus } from "@/lib/merqo/vendor-telegram";
import {
  connectTelegram,
  disconnectTelegram,
  sendTestTelegram,
} from "./telegram-actions";

const TEST_RESULTS = {
  sent: "Test message sent. Check Telegram.",
  not_linked: "Telegram is not connected, so no test message was sent.",
  failed:
    "Could not confirm the test message was sent. Check Telegram before trying again.",
};

// Marks a message the server wrote for the vendor, unlike a transport error.
class Refused extends Error {}

export function TelegramCard({
  linkStatus,
}: {
  linkStatus: TelegramLinkStatus;
}) {
  const router = useRouter();
  const [checking, startCheck] = useTransition();
  const [testing, startTest] = useTransition();
  const [testResult, setTestResult] = useState<string | null>(null);

  function sendTest() {
    setTestResult(null);
    startTest(async () => {
      try {
        const result = await sendTestTelegram();
        setTestResult(
          result.success ? TEST_RESULTS[result.result] : result.error,
        );
        // The card still says Connected; re-read so it stops claiming that.
        if (result.success && result.result === "not_linked") router.refresh();
      } catch {
        setTestResult(TEST_RESULTS.failed);
      }
    });
  }

  async function connect() {
    setTestResult(null);
    const result = await connectTelegram();
    if (!result.success) throw new Refused(result.error);
    return { deepLink: result.deepLink, qrSvgMarkup: result.qrSvgMarkup };
  }

  async function disconnect() {
    const result = await disconnectTelegram();
    if (!result.success) throw new Refused(result.error);
    setTestResult(null);
    router.refresh();
  }

  function connectionProps() {
    if (linkStatus === "unknown") return { connected: "unknown" as const };
    if (linkStatus === "linked") {
      return { connected: true as const, onDisconnect: disconnect };
    }
    return { connected: false as const, onConnect: connect };
  }

  return (
    <VendorTelegramSection
      {...connectionProps()}
      description="Get a Telegram message when a new order comes in, or when a payment arrives for a cancelled order."
      disconnectConsequence="New-order alerts and warnings about payments on cancelled orders stop. The connection is shared by all your merqo kits, so their Telegram messages stop too. You can connect again later."
      onCheckConnection={() => startCheck(() => router.refresh())}
      checking={checking}
      onError={(error) =>
        toast.error(
          error instanceof Refused
            ? error.message
            : "Could not reach QKit. Check your connection and try again.",
        )
      }
      actions={
        <Button
          type="button"
          variant="outline"
          disabled={testing}
          onClick={sendTest}
        >
          {testing ? "Sending…" : "Send test"}
        </Button>
      }
    >
      {(linkStatus === "linked" || testResult !== null) && (
        <p role="status" className="text-sm empty:sr-only">
          {testResult}
        </p>
      )}
    </VendorTelegramSection>
  );
}
