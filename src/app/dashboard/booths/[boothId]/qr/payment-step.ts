import type { PaymentSetup } from "@/lib/paykit/payment-setup";
import type { PaymentStep } from "./go-live-card";

/**
 * A booth that does not take payment needs nothing from paykit, so it is done
 * whatever paykit holds. Otherwise the step ticks only when details are on
 * file in paykit.
 */
export function paymentStepOf(
  state: PaymentSetup["state"],
  takesPayment: boolean,
): PaymentStep {
  if (!takesPayment) return "notNeeded";
  if (state === "unreachable") return "unknown";
  if (state === "none") return "missing";
  return "ready";
}
