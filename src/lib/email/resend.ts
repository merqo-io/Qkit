// Server-only. Sends one email through Resend's REST API with fetch, so no SDK
// dependency is added.

const RESEND_ENDPOINT = "https://api.resend.com/emails";

// A hung Resend call must not hold the after() task open for the whole function budget.
const SEND_TIMEOUT_MS = 8000;

let warnedUnconfigured = false;

export type OutgoingEmail = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

/** True when both env vars are set; staging and prod run without email until they are. */
export function emailConfigured(): boolean {
  const configured = !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM;
  if (!configured && !warnedUnconfigured) {
    warnedUnconfigured = true;
    console.warn("email: RESEND_API_KEY or RESEND_FROM unset, emails skipped");
  }
  return configured;
}

/** Lets the order page hide the receipt control when nothing could be sent. */
export function emailAvailable(): boolean {
  return emailConfigured();
}

/** Never throws. Returns whether Resend accepted the message. */
export async function sendEmail(message: OutgoingEmail): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!apiKey || !from) return false;
  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!res.ok) {
      // The response body can echo the recipient; log the status only.
      console.error("sendEmail: Resend rejected the message", res.status);
      return false;
    }
    return true;
  } catch (err) {
    console.error(
      "sendEmail failed",
      err instanceof Error ? err.name : "unknown",
    );
    return false;
  }
}
