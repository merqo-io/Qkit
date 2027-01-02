"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@merqo/ui/primitives";
import { Mail, X } from "lucide-react";

import { receiptEmailSchema } from "@/lib/schemas";
import { emailReceipt } from "./email-actions";
import { RECEIPT_COPY } from "./order-status-copy";

type Phase = "closed" | "form" | "busy" | "done";

/**
 * A quiet "Email me a receipt" control at the foot of the order summary. The
 * address is validated here with the same schema the server action uses so a
 * typo never costs a round trip; the server's own failures show as plain
 * messages. The address lives only in this component's state.
 */
export function ReceiptEmail({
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
  const inputRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [phase, setPhase] = useState<Phase>("closed");
  const [error, setError] = useState<string | null>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  // "closed" is also the first render, where taking focus would scroll the page
  // down to this control.
  const dismissed = useRef(false);

  useEffect(() => {
    if (phase === "form") inputRef.current?.focus();
    if (phase === "closed" && dismissed.current) openRef.current?.focus();
  }, [phase]);

  function close() {
    dismissed.current = true;
    setEmail("");
    setError(null);
    setPhase("closed");
  }

  function reopen() {
    setEmail("");
    setError(null);
    setPhase("form");
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase !== "form") return;
    const parsed = receiptEmailSchema.safeParse(email.trim());
    if (!parsed.success) {
      setError(RECEIPT_COPY.errors.invalid_email);
      return;
    }
    setError(null);
    setPhase("busy");
    let result: Awaited<ReturnType<typeof emailReceipt>>;
    try {
      result = await emailReceipt({
        boothId,
        orderNumber,
        token,
        email: parsed.data,
      });
    } catch {
      setError(RECEIPT_COPY.errors.unavailable);
      setPhase("form");
      return;
    }
    if (result.ok) {
      setEmail("");
      setPhase("done");
      return;
    }
    setError(RECEIPT_COPY.errors[result.error]);
    setPhase("form");
  }

  const showForm = phase === "form" || phase === "busy";

  return (
    <section className="px-[18px]">
      {phase === "closed" && (
        <Button
          ref={openRef}
          type="button"
          variant="link"
          onClick={() => setPhase("form")}
          className="min-h-11 w-full text-base text-foreground underline"
        >
          <Mail className="size-4" aria-hidden="true" />
          {RECEIPT_COPY.open}
        </Button>
      )}

      {showForm && (
        <form onSubmit={onSubmit} noValidate className="space-y-2 text-left">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`${uid}-email`}
              className="block text-base font-medium"
            >
              {RECEIPT_COPY.label}
            </label>
            {/* Negative margins keep the 44px target from stretching the label row. */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={RECEIPT_COPY.close}
              disabled={phase === "busy"}
              onClick={close}
              className="-my-2 -mr-3 size-11 text-muted-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
          <div className="flex gap-2">
            <input
              ref={inputRef}
              id={`${uid}-email`}
              type="email"
              inputMode="email"
              autoComplete="email"
              aria-invalid={error ? true : undefined}
              aria-describedby={`${ids.consent} ${ids.error}`}
              placeholder={RECEIPT_COPY.placeholder}
              value={email}
              disabled={phase === "busy"}
              onChange={(e) => setEmail(e.target.value)}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-base"
            />
            <Button
              type="submit"
              disabled={phase === "busy"}
              className="min-h-11 rounded-xl px-4 text-base"
            >
              {phase === "busy" ? RECEIPT_COPY.busy : RECEIPT_COPY.submit}
            </Button>
          </div>
          <p id={ids.consent} className="text-sm text-muted-foreground">
            {RECEIPT_COPY.consent}
          </p>
        </form>
      )}

      {/* Both live regions stay mounted and in layout (never display:none) so a
          screen reader announces the text change; a node inserted with its text
          already in it is often missed. not-empty:mt-2 means an empty region
          adds no gap. */}
      <div className="text-left">
        <p
          role="status"
          className="text-base font-medium text-primary not-empty:mt-2"
        >
          {phase === "done" ? RECEIPT_COPY.success : ""}
        </p>
        <p
          id={ids.error}
          role="alert"
          className="text-base text-destructive not-empty:mt-2"
        >
          {error ?? ""}
        </p>
        {phase === "done" && (
          <button
            type="button"
            onClick={reopen}
            className="min-h-11 text-base text-muted-foreground underline underline-offset-4"
          >
            {RECEIPT_COPY.another}
          </button>
        )}
      </div>
    </section>
  );
}
