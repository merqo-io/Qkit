"use client";

import { useEffect, useRef, useState } from "react";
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
  const latest = useRef({ ...options, holdTaps: guard.holdTaps });
  useEffect(() => {
    latest.current = { ...options, holdTaps: guard.holdTaps };
  });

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
          toast.success("This payment was already accepted.");
          latest.current.onDecided?.();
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
  }, [orderId, attempt, followsOn]);

  function reload() {
    setAsking(false);
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }

  function declined() {
    toast.success("Marked as not received", {
      description: `${options.customerName || "The customer"} can pay or send a screenshot again.`,
    });
    latest.current.onClose(true);
  }

  function accepted(started: boolean, cents: number) {
    latest.current.onSettled();
    if (latest.current.waiting > 0) {
      guard.changeStep();
      setState({ kind: "accepted", started, cents });
      return;
    }
    toast.success(
      "Payment accepted",
      started
        ? { description: `Order #${options.number} started.` }
        : undefined,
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
      const res = await decidePayment(orderId, decision, review.status);
      if (res.success) {
        options.onDecided?.();
        if (res.refund) setState({ kind: "refund", message: res.refund });
        else if (decision === "confirm")
          accepted(res.started, review.amountCents);
        else declined();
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
