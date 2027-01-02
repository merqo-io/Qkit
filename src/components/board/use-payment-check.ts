"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";

import {
  decidePayment,
  loadPaymentCheck,
} from "@/app/dashboard/payment-check-actions";
import type { CheckState, Review } from "./check-payment-types";

const OFFLINE = "No connection. Check your internet and try again.";
// A second tap this soon after the buttons changed is the same finger, not a
// new decision.
const GUARD_MS = 600;
const LAGGING = "The board will update shortly.";
const ALREADY = "This payment was already accepted.";

type Options = {
  orderId: string;
  number: string | null;
  customerName: string;
  waiting: number;
  followsOn: boolean;
  onClose: (settled: boolean) => void;
  onDecided?: () => void;
  onSaving: (saving: boolean) => void;
  onSettled: () => void;
};

function toastDeclined(
  customerName: string,
  result: { cancelled?: true; lagging?: true },
) {
  let description = `${customerName || "The customer"} can pay or send a screenshot again.`;
  if (result.lagging) description = LAGGING;
  if (result.cancelled)
    description = "This order was cancelled, so there is nothing to pay.";
  toast.success("Marked as not received", { description });
}

// The button that was tapped is gone after a change of step, so the new
// question takes the focus, which is also what reads it out.
function useStepGuard(followsOn: boolean) {
  const until = useRef(0);
  const title = useRef<HTMLHeadingElement>(null);
  const takeFocus = useRef(followsOn);
  useEffect(() => {
    if (!takeFocus.current) return;
    takeFocus.current = false;
    title.current?.focus();
  });
  const holdTaps = () => {
    until.current = performance.now() + GUARD_MS;
  };
  return {
    title,
    holdTaps,
    changeStep: () => {
      holdTaps();
      takeFocus.current = true;
    },
    unlessHeld: (action: () => void) => {
      if (performance.now() >= until.current) action();
    },
  };
}

type Latest = Options & { holdTaps: () => void; changeStep: () => void };

function useLoadedCheck(
  {
    orderId,
    followsOn,
    attempt,
  }: { orderId: string; followsOn: boolean; attempt: number },
  latest: RefObject<Latest>,
  setState: (state: CheckState) => void,
) {
  useEffect(() => {
    let stale = false;
    loadPaymentCheck(orderId).then(
      (res) => {
        if (stale) return;
        if (!res.success) setState({ kind: "error", message: res.error });
        else if (res.check.state === "review") {
          if (followsOn) latest.current.holdTaps();
          setState({ kind: "review", review: res.check });
        } else {
          latest.current.onDecided?.();
          const { amountCents, lagging } = res.check;
          const note = lagging ? `${ALREADY} ${LAGGING}` : ALREADY;
          if (followsOn && latest.current.waiting > 0) {
            latest.current.onSettled();
            latest.current.changeStep();
            setState({
              kind: "accepted",
              started: false,
              cents: amountCents,
              note,
            });
            return;
          }
          toast.success(note);
          latest.current.onClose(true);
        }
      },
      () => {
        if (!stale) setState({ kind: "error", message: OFFLINE });
      },
    );
    return () => {
      stale = true;
    };
  }, [orderId, attempt, followsOn, latest, setState]);
}

/** One order's payment: what PayKit holds and what the vendor does about it. */
export function usePaymentCheck(options: Options) {
  const { orderId, followsOn } = options;
  const [state, setState] = useState<CheckState>({ kind: "loading" });
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const inFlight = useRef(false);
  const guard = useStepGuard(followsOn);
  const { holdTaps, changeStep } = guard;
  const latest = useRef({ ...options, holdTaps, changeStep });
  useEffect(() => {
    latest.current = { ...options, holdTaps, changeStep };
  });

  useLoadedCheck({ orderId, followsOn, attempt }, latest, setState);

  function reload() {
    setAsking(false);
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }

  function accepted(started: boolean, cents: number, lagging?: true) {
    const note = lagging ? LAGGING : undefined;
    latest.current.onSettled();
    if (latest.current.waiting > 0) {
      guard.changeStep();
      setState({ kind: "accepted", started, cents, note });
      return;
    }
    const description = started ? `Order #${options.number} started.` : note;
    toast.success(
      "Payment accepted",
      description ? { description } : undefined,
    );
    latest.current.onClose(true);
  }

  async function decide(decision: "confirm" | "decline", review: Review) {
    if (inFlight.current) return;
    inFlight.current = true;
    options.onSaving(true);
    setSaving(true);
    setNotice(null);
    try {
      const res = await decidePayment(
        orderId,
        decision,
        review.status,
        review.claimedAt,
      );
      if (res.success) {
        options.onDecided?.();
        if (res.refund) setState({ kind: "refund", message: res.refund });
        else if (decision === "confirm")
          accepted(res.started, review.amountCents, res.lagging);
        else {
          toastDeclined(options.customerName, res);
          latest.current.onClose(true);
        }
        return;
      }
      setNotice(res.error);
      if (res.changed) {
        options.onDecided?.();
        reload();
      }
    } catch {
      setNotice(OFFLINE);
    } finally {
      inFlight.current = false;
      options.onSaving(false);
      setSaving(false);
    }
  }

  function step(toAsking: boolean) {
    guard.unlessHeld(() => {
      guard.changeStep();
      setAsking(toAsking);
    });
  }

  return {
    state,
    asking,
    notice,
    saving,
    title: guard.title,
    unlessHeld: guard.unlessHeld,
    reload,
    ask: () => step(true),
    back: () => step(false),
    decide: (decision: "confirm" | "decline", review: Review) =>
      guard.unlessHeld(() => void decide(decision, review)),
  };
}
