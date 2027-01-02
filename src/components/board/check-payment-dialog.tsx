"use client";

import { useRef, type RefObject } from "react";
import { Check, ExternalLink } from "lucide-react";
import { Money } from "@merqo/ui";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@merqo/ui/primitives";

import { paykitConfirmUrl } from "@/lib/paykit/review-url";
import { useReturnTo } from "@/lib/paykit/use-return-to";
import { Decisions } from "./check-payment-decisions";
import { Evidence } from "./check-payment-evidence";
import { BUTTON_CLASS, type CheckState } from "./check-payment-types";
import { usePaymentCheck } from "./use-payment-check";

export type CheckPaymentTarget = {
  orderId: string;
  number: string | null;
  customerName: string;
};

type Props = CheckPaymentTarget & {
  /** Accepting starts the order: pending, and not waiting for an arrival. */
  willStart: boolean;
  /** Other payments on the board still to be checked. */
  waiting?: number;
  /** Opened from the one before, so a double tap there must not decide here. */
  followsOn?: boolean;
  onNext?: () => void;
  /** `settled` when the payment was dealt with, so its button is going away. */
  onClose: (settled: boolean) => void;
  /** Stands in for the focus return a dialog trigger would give. */
  onCloseFocus?: () => void;
  /** The order or its payment moved, so the board should re-read. */
  onDecided?: () => void;
};

type Flags = { saving: boolean; settled: boolean };

/** Mounted only while open, so each opening reads PayKit afresh. */
export function CheckPaymentDialog({ onCloseFocus, ...props }: Props) {
  // What the dialog needs to know about the payment inside it when closing.
  const flags = useRef<Flags>({ saving: false, settled: false });

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !flags.current.saving)
          props.onClose(flags.current.settled);
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onCloseFocus?.();
        }}
        className="flex max-h-[92dvh] flex-col gap-3 p-4 font-sans motion-reduce:animate-none motion-reduce:transition-none sm:max-w-md sm:p-6 [&>button]:top-2 [&>button]:right-2 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center"
      >
        <PaymentCheck
          key={props.orderId}
          {...props}
          onSaving={(saving) => {
            flags.current.saving = saving;
          }}
          onSettled={() => {
            flags.current.settled = true;
          }}
          onNext={() => {
            flags.current = { saving: false, settled: false };
            props.onNext?.();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function questionFor(
  state: CheckState,
  asking: boolean,
  number: string | null,
) {
  if (state.kind === "accepted")
    return state.started ? `Order #${number} started` : "Payment accepted";
  if (state.kind !== "review") return "Check payment";
  return asking
    ? "Can you see this in your bank app?"
    : "Did this payment arrive?";
}

function Header({
  state,
  asking,
  number,
  customerName,
  titleRef,
}: {
  state: CheckState;
  asking: boolean;
  number: string | null;
  customerName: string;
  titleRef: RefObject<HTMLHeadingElement | null>;
}) {
  const done = state.kind === "accepted";
  const warning = state.kind === "review" && !asking && state.review.warning;
  return (
    <DialogHeader className="gap-2 text-left">
      <DialogDescription className="pr-10 break-words">
        {[`Order #${number}`, customerName].filter(Boolean).join(" · ")}
      </DialogDescription>
      {warning && (
        <div
          role="alert"
          className="rounded-lg border-2 border-destructive bg-destructive/10 p-3"
        >
          <p className="font-bold text-destructive">
            Check your bank app first
          </p>
          <p className="text-sm break-words">{warning}</p>
        </div>
      )}
      {done && (
        <span className="mx-auto grid size-20 place-items-center rounded-full bg-success/15 text-success">
          <Check className="size-11" strokeWidth={3} aria-hidden="true" />
        </span>
      )}
      <DialogTitle
        ref={titleRef}
        tabIndex={-1}
        className={`text-xl leading-snug outline-none ${done ? "text-center" : ""}`}
      >
        {questionFor(state, asking, number)}
      </DialogTitle>
      {state.kind === "review" && (
        <p className="font-mono text-[2.875rem] leading-none font-bold">
          <Money cents={state.review.amountCents} />
        </p>
      )}
      {state.kind === "accepted" && (
        <p className="text-center text-sm text-muted-foreground">
          <Money cents={state.cents} />
          {customerName && ` from ${customerName}`}
        </p>
      )}
    </DialogHeader>
  );
}

function Body({
  state,
  asking,
  onReload,
}: {
  state: CheckState;
  asking: boolean;
  onReload: () => void;
}) {
  return (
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
      {state.kind === "review" &&
        (asking ? (
          <p className="text-sm text-muted-foreground">
            A screenshot can be reused or edited. Once you accept, it can&apos;t
            be undone.
          </p>
        ) : (
          <Evidence review={state.review} onReload={onReload} />
        ))}
    </div>
  );
}

function PayKitLink({ orderId }: { orderId: string }) {
  const returnTo = useReturnTo();
  return (
    <a
      href={paykitConfirmUrl(orderId, returnTo)}
      target="_blank"
      rel="noreferrer"
      className="flex min-h-12 items-center justify-center gap-1.5 text-sm text-muted-foreground underline underline-offset-4"
    >
      Open in PayKit
      <ExternalLink className="size-3.5" aria-hidden="true" />
    </a>
  );
}

function PaymentCheck({
  willStart,
  waiting = 0,
  followsOn = false,
  onNext,
  ...props
}: Omit<Props, "onCloseFocus"> & {
  onSaving: (saving: boolean) => void;
  onSettled: () => void;
}) {
  const check = usePaymentCheck({ ...props, waiting, followsOn });
  const { state, asking, notice } = check;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Header
        state={state}
        asking={asking}
        number={props.number}
        customerName={props.customerName}
        titleRef={check.title}
      />
      <Body state={state} asking={asking} onReload={check.reload} />
      <div className="grid gap-2">
        {notice && (
          <p role="alert" className="text-sm font-semibold">
            {notice}
          </p>
        )}
        {state.kind === "error" && (
          <Button type="button" className={BUTTON_CLASS} onClick={check.reload}>
            Try again
          </Button>
        )}
        {state.kind === "review" && (
          <Decisions
            key={String(asking)}
            review={state.review}
            asking={asking}
            willStart={willStart}
            saving={check.saving}
            onAsk={check.ask}
            onBack={check.back}
            onDecide={(decision) => check.decide(decision, state.review)}
          />
        )}
        {state.kind === "accepted" && (
          <>
            {waiting > 0 && (
              <Button
                type="button"
                className={BUTTON_CLASS}
                onClick={() => check.unlessHeld(() => onNext?.())}
              >
                Check next payment ({waiting} left)
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className={BUTTON_CLASS}
              onClick={() => check.unlessHeld(() => props.onClose(true))}
            >
              Back to board
            </Button>
          </>
        )}
        {state.kind !== "accepted" && !asking && (
          <PayKitLink orderId={props.orderId} />
        )}
      </div>
    </div>
  );
}
