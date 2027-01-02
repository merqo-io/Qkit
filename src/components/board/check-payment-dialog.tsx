"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Money } from "@merqo/ui";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@merqo/ui/primitives";

import {
  decidePayment,
  loadPaymentCheck,
  type PaymentCheckView,
} from "@/app/dashboard/payment-check-actions";
import { paykitConfirmUrl } from "@/lib/paykit/review-url";
import { useReturnTo } from "@/lib/paykit/use-return-to";

type Review = Extract<PaymentCheckView, { state: "review" }>;

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  // Decided, with something the vendor still has to do: nothing to retry.
  | { kind: "refund"; message: string }
  | { kind: "review"; review: Review };

const OFFLINE = "No connection. Check your internet and try again.";
const BUTTON_CLASS = "h-12 w-full rounded-lg text-base font-medium";

function Screenshot({ url, onReload }: { url: string; onReload: () => void }) {
  const [large, setLarge] = useState(false);
  const [failed, setFailed] = useState(false);

  if (failed)
    return (
      <div className="grid gap-2 rounded-lg border border-border p-3">
        <p className="text-sm">
          The screenshot did not load. The link may have expired.
        </p>
        <Button
          type="button"
          variant="outline"
          className={BUTTON_CLASS}
          onClick={onReload}
        >
          Reload
        </Button>
      </div>
    );

  return (
    <button
      type="button"
      onClick={() => setLarge((value) => !value)}
      aria-expanded={large}
      aria-label={large ? "Shrink screenshot" : "Enlarge screenshot"}
      className={`block w-full rounded-lg border border-border bg-muted ${large ? "cursor-zoom-out" : "cursor-zoom-in"}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived address that next/image must not cache or proxy */}
      <img
        src={url}
        alt="Customer's payment screenshot"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={
          large
            ? "h-auto w-full rounded-lg"
            : "mx-auto max-h-[36dvh] w-auto max-w-full object-contain"
        }
      />
    </button>
  );
}

function Evidence({
  review,
  onReload,
}: {
  review: Review;
  onReload: () => void;
}) {
  return (
    <>
      {review.proofUrl ? (
        <Screenshot
          key={review.proofUrl}
          url={review.proofUrl}
          onReload={onReload}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          There is no screenshot for this payment.
        </p>
      )}
      {review.amountMatch === true && (
        <p className="flex items-center gap-1.5 font-semibold">
          <Check className="size-4 shrink-0" aria-hidden="true" />
          Amount found in the screenshot
        </p>
      )}
    </>
  );
}

// A payment with a warning takes two taps, as accepting can't be undone.
function Decisions({
  review,
  willStart,
  saving,
  onDecide,
}: {
  review: Review;
  willStart: boolean;
  saving: boolean;
  onDecide: (decision: "confirm" | "decline") => void;
}) {
  const [asking, setAsking] = useState(false);

  if (asking)
    return (
      <>
        <p className="text-center font-semibold">
          Accepting can&apos;t be undone
        </p>
        <Button
          type="button"
          variant="outline"
          className={BUTTON_CLASS}
          disabled={saving}
          onClick={() => setAsking(false)}
        >
          Go back
        </Button>
        <Button
          type="button"
          className={BUTTON_CLASS}
          disabled={saving}
          onClick={() => onDecide("confirm")}
        >
          Yes, accept payment
        </Button>
      </>
    );

  const accept = willStart ? "Accept and start order" : "Accept payment";
  return (
    <>
      <Button
        type="button"
        variant={review.warning ? "outline" : "default"}
        className={BUTTON_CLASS}
        disabled={saving}
        onClick={() => (review.warning ? setAsking(true) : onDecide("confirm"))}
      >
        {review.warning ? "Accept anyway" : accept}
      </Button>
      {review.status === "claimed" && (
        <Button
          type="button"
          variant="outline"
          className={BUTTON_CLASS}
          disabled={saving}
          onClick={() => onDecide("decline")}
        >
          Not received
        </Button>
      )}
    </>
  );
}

export type CheckPaymentTarget = {
  orderId: string;
  number: string | null;
  customerName: string;
};

type Props = CheckPaymentTarget & {
  /** Accepting starts the order: pending, and not waiting for an arrival. */
  willStart: boolean;
  /** `settled` when the payment was dealt with, so its button is going away. */
  onClose: (settled: boolean) => void;
  /** Stands in for the focus return a dialog trigger would give. */
  onCloseFocus?: () => void;
  /** The order or its payment moved, so the board should re-read. */
  onDecided?: () => void;
};

/** Mounted only while open, so each opening reads PayKit afresh. */
export function CheckPaymentDialog({
  orderId,
  number,
  customerName,
  willStart,
  onClose,
  onCloseFocus,
  onDecided,
}: Props) {
  const returnTo = useReturnTo();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const inFlight = useRef(false);
  const callbacks = useRef({ onClose, onDecided });
  useEffect(() => {
    callbacks.current = { onClose, onDecided };
  });

  useEffect(() => {
    let stale = false;
    loadPaymentCheck(orderId).then(
      (res) => {
        if (stale) return;
        if (!res.success) setState({ kind: "error", message: res.error });
        else if (res.check.state === "review")
          setState({ kind: "review", review: res.check });
        else {
          toast.success("This payment was already accepted.");
          callbacks.current.onDecided?.();
          callbacks.current.onClose(true);
        }
      },
      () => {
        if (!stale) setState({ kind: "error", message: OFFLINE });
      },
    );
    return () => {
      stale = true;
    };
  }, [orderId, attempt]);

  function reload() {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }

  async function decide(decision: "confirm" | "decline", review: Review) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setNotice(null);
    try {
      const res = await decidePayment(orderId, decision, review.status);
      if (res.success && res.refund) {
        onDecided?.();
        setState({ kind: "refund", message: res.refund });
        return;
      }
      if (res.success) {
        const accepted = res.started
          ? "Payment accepted. Order started."
          : "Payment accepted.";
        toast.success(
          decision === "confirm"
            ? accepted
            : "Marked as not received. The customer can try again.",
        );
        onDecided?.();
        onClose(true);
        return;
      }
      setNotice(res.error);
      if (res.changed) {
        onDecided?.();
        reload();
      }
    } catch {
      setNotice(OFFLINE);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose(false);
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onCloseFocus?.();
        }}
        className="flex max-h-[92dvh] flex-col gap-3 p-4 font-sans sm:max-w-md sm:p-6 [&>button]:top-2 [&>button]:right-2 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center"
      >
        <DialogHeader className="text-left">
          <DialogTitle>Check payment</DialogTitle>
          <DialogDescription className="break-words">
            Order #{number} · {customerName}
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto overscroll-contain">
          {state.kind === "loading" && (
            <p role="status" className="py-6 text-center">
              Loading payment...
            </p>
          )}
          {(state.kind === "error" || state.kind === "refund") && (
            <p role="alert" className="py-3">
              {state.message}
            </p>
          )}
          {state.kind === "review" && (
            <>
              <p className="font-mono text-3xl font-bold">
                <Money cents={state.review.amountCents} />
              </p>
              <Evidence review={state.review} onReload={reload} />
            </>
          )}
        </div>

        <div className="grid gap-2">
          {state.kind === "review" && state.review.warning && (
            <p role="alert" className="font-semibold text-destructive">
              {state.review.warning}
            </p>
          )}
          {notice && (
            <p role="alert" className="text-sm font-semibold">
              {notice}
            </p>
          )}
          {state.kind === "error" && (
            <Button type="button" className={BUTTON_CLASS} onClick={reload}>
              Try again
            </Button>
          )}
          {state.kind === "review" && (
            <Decisions
              key={attempt}
              review={state.review}
              willStart={willStart}
              saving={saving}
              onDecide={(decision) => void decide(decision, state.review)}
            />
          )}
          <a
            href={paykitConfirmUrl(orderId, returnTo)}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-12 items-center justify-center gap-1.5 text-sm text-muted-foreground underline underline-offset-4"
          >
            Open in PayKit
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}
