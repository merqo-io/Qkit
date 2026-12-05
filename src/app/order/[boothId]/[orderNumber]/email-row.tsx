"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@merqo/ui/primitives";
import { Mail } from "lucide-react";

import { readyEmailSchema } from "@/lib/schemas";
import { subscribeReadyEmail } from "./email-actions";
import { ALERT_COPY } from "./order-status-copy";

type Phase = "idle" | "busy" | "done";

/**
 * The Email row of the alert sheet. The address is validated here with the
 * same schema the server action uses so a typo never costs a round trip, and
 * the server's own failures are shown as plain messages.
 */
export function EmailRow({
  boothId,
  orderNumber,
  token,
}: {
  boothId: string;
  orderNumber: string;
  token: string;
}) {
  const uid = useId();
  const ids = { consent: `${uid}-consent`, error: `${uid}-error` };
  const [email, setEmail] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase !== "idle") return;
    const parsed = readyEmailSchema.safeParse(email.trim());
    if (!parsed.success) {
      setError(ALERT_COPY.emailErrors.invalid_email);
      return;
    }
    setError(null);
    setPhase("busy");
    let result: Awaited<ReturnType<typeof subscribeReadyEmail>>;
    try {
      result = await subscribeReadyEmail({
        boothId,
        orderNumber,
        token,
        email: parsed.data,
      });
    } catch {
      setError(ALERT_COPY.emailErrors.unavailable);
      setPhase("idle");
      return;
    }
    if (result.ok) {
      setPhase("done");
      return;
    }
    setError(ALERT_COPY.emailErrors[result.error]);
    setPhase("idle");
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="space-y-2 rounded-xl border border-border bg-background p-3"
    >
      <div className="flex items-center gap-3">
        <Mail className="size-5 shrink-0 text-primary" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-left text-base font-medium">
          {ALERT_COPY.emailTitle}
        </p>
      </div>
      <div className="flex gap-2">
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          aria-label={ALERT_COPY.emailTitle}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${ids.consent} ${ids.error}`}
          placeholder={ALERT_COPY.emailPlaceholder}
          value={email}
          disabled={phase === "done"}
          onChange={(e) => setEmail(e.target.value)}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-base"
        />
        <Button
          type="submit"
          variant="outline"
          disabled={phase !== "idle"}
          className="min-h-11 rounded-full border-primary/40 bg-primary/[0.04] px-4 text-primary hover:bg-primary/10"
        >
          {phase === "busy" ? ALERT_COPY.emailBusy : ALERT_COPY.emailSubmit}
        </Button>
      </div>
      {/* Both live regions stay mounted and in layout (never display:none) so a
          screen reader announces the text change; a node inserted with its text
          already in it is often missed. They live in one block with the consent
          line so an empty region adds no gap: its margin only applies when it
          has text. */}
      <div>
        <p
          id={ids.consent}
          className="text-left text-[13px] text-muted-foreground"
        >
          {ALERT_COPY.emailConsent}
        </p>
        <p
          role="status"
          className="text-left text-base font-medium text-primary not-empty:mt-2"
        >
          {phase === "done" ? ALERT_COPY.emailSuccess : ""}
        </p>
        <p
          id={ids.error}
          role="alert"
          className="text-left text-base text-destructive not-empty:mt-2"
        >
          {error ?? ""}
        </p>
      </div>
    </form>
  );
}
